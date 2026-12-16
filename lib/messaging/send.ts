import 'server-only'
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { bookingSlots, bookings, customers, messageLog, tenants } from '@/db/schema'
import type { MessageChannel, MessageEvent } from './channels'
import { creditsFor, releaseCredits, reserveCredits } from './credits'
import { getOrCreateMessage } from './log'
import { createMsg91Provider } from './msg91'
import { MessagingSendError, type MessagingProvider, type OutboundMessage } from './provider'
import { formatWhen } from './text'
import { normalizePhone } from '@/lib/customers/phone'

/**
 * Sends one booking message and charges credits for it — correctly.
 *
 * ── The flow ────────────────────────────────────────────────────────────────
 *   no phone / customer opted out          → nothing (opt-out is logged)
 *   WhatsApp: log row → reserve 1 → send
 *       sent                               → keep the credit, wait for the callback
 *       failed at send                     → release, then the SMS backup
 *       late failure (webhook.ts)          → release, then the SMS backup
 *   SMS backup: log row → reserve 2 → send
 *       fewer than 2 credits               → skipped, nothing charged
 *       failed                             → release
 *
 * Every step is keyed to the log row (one per booking + event + channel), and
 * the SQL functions make reserve and release once-only, so a retry, a double
 * submit or a replayed callback cannot charge, refund or send a second time:
 * the loser of any race finds the row already taken ("duplicate") and stops.
 *
 * ── Never in a transaction, never throws ────────────────────────────────────
 * Call this AFTER the booking transaction has committed, and not awaited by
 * the request that took the booking. It holds no locks across the network call
 * and swallows its own errors (logging a sanitised line): a messaging fault
 * must never fail or slow a booking.
 *
 * Owner connection throughout — arena_app can read the log but never write it.
 */

export type AttemptResult =
  | { result: 'sent'; channel: MessageChannel }
  | { result: 'failed'; channel: MessageChannel; reason: string }
  | { result: 'skipped'; channel: MessageChannel; reason: string }
  | { result: 'duplicate'; channel: MessageChannel }

export type SendOutcome =
  | { outcome: 'nothing'; reason: 'no_booking' | 'no_phone' | 'wrong_state' | 'error' }
  | { outcome: 'attempted'; attempts: AttemptResult[] }

type Deps = { db?: DB; provider?: MessagingProvider }

type Ctx = {
  db: DB
  provider: MessagingProvider
  tenantId: string
  bookingId: string
  event: MessageEvent
  phone: string
  optedOut: boolean
  message: OutboundMessage
}

/** A tenant's name and the booking's contact details, as the message needs them. */
async function loadContext(db: DB, bookingId: string, event: MessageEvent): Promise<Omit<Ctx, 'db' | 'provider'> | 'wrong_state' | null> {
  const [b] = await db
    .select({
      tenantId: bookings.tenantId,
      bookingNumber: bookings.bookingNumber,
      phone: bookings.customerPhone,
      status: bookings.status,
      customerId: bookings.customerId,
      reservedFor: bookings.reservedFor,
      createdAt: bookings.createdAt,
      tenantName: tenants.name,
      timezone: tenants.timezone,
    })
    .from(bookings)
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .where(eq(bookings.id, bookingId))
    .limit(1)
  // A last line of defence behind the call sites: "confirmed" is never sent for a
  // booking that is unpaid or cancelled, nor "cancelled" for one that is not.
  if (b && !eventMatchesStatus(event, b.status)) return 'wrong_state'
  if (!b || !b.phone) return b ? { ...emptyCtx(bookingId, event, b.tenantId), phone: '' } : null

  // Opt-out belongs to the PERSON, not to how this booking was entered. A
  // walk-in or a staff-entered booking carries only a phone number and no
  // customer_id, yet the same number may belong to a customer who opted out —
  // so look the customer up by (tenant, phone) as well as by id, and honour an
  // opt-out from either. customers.phone is stored E.164 (migration 0014); the
  // booking's number is whatever was typed, so match the normalised form too.
  const normalized = normalizePhone(b.phone)
  const phones = [...new Set([b.phone, normalized].filter((p): p is string => !!p))]
  const owners = await db
    .select({ smsOptIn: customers.smsOptIn })
    .from(customers)
    .where(
      and(
        eq(customers.tenantId, b.tenantId),
        or(b.customerId ? eq(customers.id, b.customerId) : undefined, inArray(customers.phone, phones)),
      ),
    )
  const optedOut = owners.some((c) => !c.smsOptIn)

  const [slot] = await db
    .select({ startsAt: bookingSlots.startsAt })
    .from(bookingSlots)
    .where(eq(bookingSlots.bookingId, bookingId))
    .orderBy(asc(bookingSlots.startsAt))
    .limit(1)
  const startsAt = b.reservedFor ?? slot?.startsAt ?? b.createdAt

  return {
    tenantId: b.tenantId,
    bookingId,
    event,
    phone: b.phone,
    optedOut,
    message: {
      phone: b.phone,
      event,
      businessName: b.tenantName,
      bookingRef: b.bookingNumber,
      when: formatWhen(startsAt, b.timezone),
    },
  }
}

export function eventMatchesStatus(event: MessageEvent, status: string): boolean {
  return event === 'cancelled' ? status === 'cancelled' : status !== 'cancelled' && status !== 'pending_payment'
}

function emptyCtx(bookingId: string, event: MessageEvent, tenantId: string) {
  return {
    tenantId,
    bookingId,
    event,
    phone: '',
    optedOut: false,
    message: { phone: '', event, businessName: '', bookingRef: '', when: '' },
  }
}

async function mark(
  db: DB,
  id: string,
  patch: Partial<{ status: string; skipReason: string | null; creditsCharged: number; providerMessageId: string }>,
) {
  await db.update(messageLog).set(patch).where(eq(messageLog.id, id))
}

/** One channel, one message: log row → reserve → send → settle. */
async function attempt(c: Ctx, channel: MessageChannel): Promise<AttemptResult> {
  const row = await getOrCreateMessage(c.db, {
    tenantId: c.tenantId,
    bookingId: c.bookingId,
    event: c.event,
    channel,
    recipientPhone: c.phone,
  })
  // Someone already owns this message (a retry, a double submit, a replay).
  if (!row.created) return { result: 'duplicate', channel }

  if (c.optedOut) {
    await mark(c.db, row.id, { status: 'skipped', skipReason: 'opted_out' })
    return { result: 'skipped', channel, reason: 'opted_out' }
  }

  if (!c.provider.isConfigured(channel)) {
    // Fail closed. The reason names the channel, never a setting's value.
    console.warn(`[messaging] ${channel} is not configured; message not sent`)
    await mark(c.db, row.id, { status: 'skipped', skipReason: 'not_configured' })
    return { result: 'skipped', channel, reason: 'not_configured' }
  }

  const credits = creditsFor(channel)
  const reserve = await reserveCredits(c.db, c.tenantId, row.id, credits)
  if (!reserve.ok) {
    const reason = reserve.reason === 'insufficient' ? 'insufficient_credits' : reserve.reason
    await mark(c.db, row.id, { status: 'skipped', skipReason: reason })
    return { result: 'skipped', channel, reason }
  }

  try {
    const sent =
      channel === 'whatsapp' ? await c.provider.sendWhatsApp(c.message) : await c.provider.sendSms(c.message)
    await mark(c.db, row.id, {
      status: 'sent',
      creditsCharged: credits,
      providerMessageId: sent.providerMessageId,
    })
    return { result: 'sent', channel }
  } catch (e) {
    const code = e instanceof MessagingSendError ? e.code : 'unreachable'
    // Give the credits back FIRST: if the log write below fails, the business is
    // not left out of pocket for a message that never went.
    await releaseCredits(c.db, reserve.ledgerId, `send failed (${code})`)
    await mark(c.db, row.id, { status: 'failed', skipReason: code, creditsCharged: 0 })
    console.error(`[messaging] ${channel} send failed: ${code}`)
    return { result: 'failed', channel, reason: code }
  }
}

/** True when WhatsApp's outcome means the customer still has not been told. */
function needsBackup(a: AttemptResult): boolean {
  return a.result === 'failed' || (a.result === 'skipped' && a.reason === 'not_configured')
}

/**
 * Send the confirmation/cancellation for a booking: WhatsApp, with SMS as the
 * backup. Safe to call more than once for the same booking + event.
 */
export async function sendBookingMessage(
  input: { bookingId: string; event: MessageEvent },
  deps: Deps = {},
): Promise<SendOutcome> {
  try {
    const db = deps.db ?? ownerDb
    const provider = deps.provider ?? createMsg91Provider()
    const loaded = await loadContext(db, input.bookingId, input.event)
    if (!loaded) return { outcome: 'nothing', reason: 'no_booking' }
    if (loaded === 'wrong_state') return { outcome: 'nothing', reason: 'wrong_state' }
    if (!loaded.phone) return { outcome: 'nothing', reason: 'no_phone' }
    const ctx: Ctx = { db, provider, ...loaded }

    const wa = await attempt(ctx, 'whatsapp')
    const attempts: AttemptResult[] = [wa]
    if (needsBackup(wa)) attempts.push(await attempt(ctx, 'sms'))
    return { outcome: 'attempted', attempts }
  } catch (e) {
    console.error('[messaging] send aborted:', e instanceof Error ? e.name : 'unknown error')
    return { outcome: 'nothing', reason: 'error' }
  }
}

/**
 * The SMS backup on its own — used when WhatsApp failed AFTER it was accepted
 * (a late failure callback). The SMS log row's unique key makes this once-only.
 */
export async function sendSmsBackup(
  input: { bookingId: string; event: MessageEvent },
  deps: Deps = {},
): Promise<SendOutcome> {
  try {
    const db = deps.db ?? ownerDb
    const provider = deps.provider ?? createMsg91Provider()
    const loaded = await loadContext(db, input.bookingId, input.event)
    if (!loaded) return { outcome: 'nothing', reason: 'no_booking' }
    if (loaded === 'wrong_state') return { outcome: 'nothing', reason: 'wrong_state' }
    if (!loaded.phone) return { outcome: 'nothing', reason: 'no_phone' }
    return { outcome: 'attempted', attempts: [await attempt({ db, provider, ...loaded }, 'sms')] }
  } catch (e) {
    console.error('[messaging] sms backup aborted:', e instanceof Error ? e.name : 'unknown error')
    return { outcome: 'nothing', reason: 'error' }
  }
}

// ── delivery status ──────────────────────────────────────────────────────────

export type DeliveryUpdate = { providerMessageId: string; status: 'delivered' | 'failed'; reason?: string }

export type DeliveryResult =
  | { applied: 'unknown' }
  | { applied: 'ignored' }
  | { applied: 'delivered' }
  | { applied: 'failed'; backup: { bookingId: string; event: MessageEvent } | null }

/**
 * Apply one gateway callback. Idempotent by construction: each transition is a
 * single conditional UPDATE that only the first caller can win (`status =
 * 'sent'`), and only the winner refunds. A replay, a second delivery of the
 * same callback, or a callback that arrives after a different outcome changes
 * nothing. The SMS backup is returned for the caller to run after it has
 * answered the gateway — the gateway only waits a few seconds.
 */
export async function applyDeliveryUpdate(db: DB, u: DeliveryUpdate): Promise<DeliveryResult> {
  const rows = await db
    .select({
      id: messageLog.id,
      channel: messageLog.channel,
      bookingId: messageLog.bookingId,
      event: messageLog.event,
    })
    .from(messageLog)
    .where(eq(messageLog.providerMessageId, u.providerMessageId))
  if (rows.length === 0) return { applied: 'unknown' }

  let result: DeliveryResult = { applied: 'ignored' }
  for (const row of rows) {
    if (u.status === 'delivered') {
      const won = await db
        .update(messageLog)
        .set({ status: 'delivered' })
        .where(and(eq(messageLog.id, row.id), eq(messageLog.status, 'sent')))
        .returning({ id: messageLog.id })
      if (won.length) result = { applied: 'delivered' }
      continue
    }

    const won = await db
      .update(messageLog)
      .set({ status: 'failed', skipReason: u.reason?.slice(0, 60) || 'delivery_failed', creditsCharged: 0 })
      .where(and(eq(messageLog.id, row.id), inArray(messageLog.status, ['sent'])))
      .returning({ id: messageLog.id })
    if (!won.length) continue // already settled by an earlier callback

    // We alone moved it to failed, so we alone give the credits back.
    const reserve = await db.execute<{ id: string }>(sql`
      select id from public.messaging_credit_ledger
       where message_log_id = ${row.id}::uuid and kind = 'reserve'`)
    if (reserve.rows[0]) await releaseCredits(db, reserve.rows[0].id, 'delivery failed')

    const backup =
      row.channel === 'whatsapp' && row.bookingId
        ? { bookingId: row.bookingId, event: row.event as MessageEvent }
        : null
    result = { applied: 'failed', backup }
  }
  return result
}
