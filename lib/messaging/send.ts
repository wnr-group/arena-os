import 'server-only'
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { bookingSlots, bookings, branches, customers, messageLog, resources, tenants } from '@/db/schema'
import type { MessageChannel, MessageEvent } from './channels'
import { validCrqid } from './callback'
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
 *       late failure (webhook callback)    → release, then the SMS backup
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
      customerName: bookings.customerName,
      status: bookings.status,
      customerId: bookings.customerId,
      resourceId: bookings.resourceId,
      reservedFor: bookings.reservedFor,
      reservedMinutes: bookings.reservedMinutes,
      createdAt: bookings.createdAt,
      tenantName: tenants.name,
      timezone: tenants.timezone,
      city: branches.city,
    })
    .from(bookings)
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .innerJoin(branches, eq(branches.id, bookings.branchId))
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

  // Every slot, cancelled or not: a cancelled booking's slots are kept (inactive),
  // and the cancellation message names the same resource and time as the
  // confirmation did. The resource name is the slot's own snapshot, so renaming a
  // resource later does not rewrite what the customer was told.
  const slots = await db
    .select({ startsAt: bookingSlots.startsAt, endsAt: bookingSlots.endsAt, resourceName: bookingSlots.resourceName })
    .from(bookingSlots)
    .where(eq(bookingSlots.bookingId, bookingId))
    .orderBy(asc(bookingSlots.startsAt), asc(bookingSlots.endsAt))
  const first = slots[0]
  const last = slots[slots.length - 1]
  const startsAt = b.reservedFor ?? first?.startsAt ?? b.createdAt

  // First slot's start to last slot's end. A booking with no slots (a table
  // session linked straight to its resource) uses its own reservation window.
  let endsAt: Date | null = last?.endsAt ?? null
  let resourceNames = slots.map((s) => s.resourceName)
  if (slots.length === 0) {
    if (b.reservedFor && b.reservedMinutes) endsAt = new Date(b.reservedFor.getTime() + b.reservedMinutes * 60_000)
    if (b.resourceId) {
      const [r] = await db.select({ name: resources.name }).from(resources).where(eq(resources.id, b.resourceId)).limit(1)
      if (r) resourceNames = [r.name]
    }
  }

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
      bookingId,
      customerName: b.customerName,
      city: b.city,
      resources: resourceNames,
      startsAt,
      endsAt,
      timeZone: b.timezone,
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
    message: {
      phone: '',
      event,
      businessName: '',
      bookingRef: '',
      when: '',
      bookingId,
      customerName: null,
      city: null,
      resources: [],
      startsAt: new Date(0),
      endsAt: null,
      timeZone: 'Asia/Kolkata',
    },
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

  // ── 1. hand it to the gateway. ONLY a failure of this call is a send failure.
  let sent: { providerMessageId: string }
  try {
    sent = channel === 'whatsapp' ? await c.provider.sendWhatsApp({ ...c.message, clientRef: row.id }) : await c.provider.sendSms({ ...c.message, clientRef: row.id })
  } catch (e) {
    const code = e instanceof MessagingSendError ? e.code : 'unreachable'
    // Refund and mark failed in ONE transaction: both happen or neither does.
    // A transient fault is retried; if it persists the row stays `queued` with
    // the credit HELD (never half-done), the error surfaces, and the sweep parks
    // the row as stalled for manual reconciliation — it cannot tell this apart
    // from a message that did go out, so it does not refund it.
    await settleFailedWithRetry(c.db, row.id, reserve.ledgerId, { skipReason: code }, `send failed (${code})`)
    console.error(`[messaging] ${channel} send failed: ${code}`)
    return { result: 'failed', channel, reason: code }
  }

  // ── 2. the gateway has accepted it. From here the message IS sent: failing to
  // write that down must never be treated as a send failure, or the credit would
  // be refunded and an SMS sent on top of a message the customer already has.
  await recordSent(c.db, row.id, { creditsCharged: credits, providerMessageId: sent.providerMessageId }, channel)
  return { result: 'sent', channel }
}

/**
 * Refund the reserve AND mark the row failed, atomically. messaging_release is
 * idempotent, so a retry after a rolled-back attempt refunds exactly once. The
 * status guard means only a row that is still in `from` is settled.
 */
async function settleFailed(
  db: DB,
  messageId: string,
  reserveLedgerId: string | null,
  patch: { skipReason: string },
  note: string,
  from: readonly string[] = ['queued'],
  /** Also settle a row the sweep parked as stalled (unconfirmed outcome). */
  includeStalled = false,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const settleable = includeStalled
      ? or(inArray(messageLog.status, [...from]), and(eq(messageLog.status, 'failed'), eq(messageLog.skipReason, STALLED)))
      : inArray(messageLog.status, [...from])
    const won = await tx
      .update(messageLog)
      .set({ status: 'failed', skipReason: patch.skipReason.slice(0, 60), creditsCharged: 0 })
      .where(and(eq(messageLog.id, messageId), settleable))
      .returning({ id: messageLog.id })
    if (!won.length) return false
    let ledgerId = reserveLedgerId
    if (!ledgerId) {
      const r = await tx.execute<{ id: string }>(sql`
        select id from public.messaging_credit_ledger
         where message_log_id = ${messageId}::uuid and kind = 'reserve'`)
      ledgerId = r.rows[0]?.id ?? null
    }
    if (ledgerId) await releaseCredits(tx as unknown as DB, ledgerId, note)
    return true
  })
}

/** `skip_reason` of a row the sweep could not settle: outcome unknown, credit still held. */
const STALLED = 'stalled'

/** settleFailed, retried on a transient database fault (three tries, then the last error is thrown). */
async function settleFailedWithRetry(...args: Parameters<typeof settleFailed>): Promise<boolean> {
  const delays = [0, 150, 500]
  let last: unknown
  for (const d of delays) {
    if (d) await new Promise((r) => setTimeout(r, d))
    try {
      return await settleFailed(...args)
    } catch (e) {
      last = e
    }
  }
  throw last
}

/**
 * Write down that the gateway accepted the message, retrying a transient write
 * failure. If it still cannot be written, the row stays `queued` with its credit
 * held (the message DID go, so the charge is right) and the id is logged for
 * reconciliation; the caller still reports `sent`.
 */
async function recordSent(
  db: DB,
  messageId: string,
  patch: { creditsCharged: number; providerMessageId: string },
  channel: MessageChannel,
): Promise<void> {
  const delays = [0, 150, 500]
  for (let i = 0; i < delays.length; i++) {
    if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]))
    try {
      // Guarded: only a row still `queued` becomes `sent`. A delivery callback may
      // already have settled it (matched by crqid) and must not be rolled back.
      await db.execute(sql`
        update public.message_log set
          status = case when status = 'queued' then 'sent' else status end,
          credits_charged = case when status = 'queued' then ${patch.creditsCharged}::int else credits_charged end,
          provider_message_id = ${patch.providerMessageId}
         where id = ${messageId}::uuid`)
      return
    } catch {
      /* retry */
    }
  }
  console.error(
    `[messaging] ${channel} message accepted by the gateway (id ${patch.providerMessageId}) but could not be recorded; ` +
      'it will show as queued until the sweep parks it as stalled (credit held)',
  )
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

/**
 * The SMS backup, retried a few times when it could not even be attempted (a
 * database fault before or while claiming the SMS row). Used from after() in the
 * callback route, where nothing else would retry it before the next sweep. Only
 * the "nothing happened" outcome is retried: a duplicate, a failed send or a skip
 * is final, and the SMS row's unique key keeps any retry once-only anyway.
 */
export async function sendSmsBackupWithRetry(
  input: { bookingId: string; event: MessageEvent },
  deps: Deps = {},
  delaysMs: readonly number[] = [0, 500, 2000],
): Promise<SendOutcome> {
  let out: SendOutcome = { outcome: 'nothing', reason: 'error' }
  for (const d of delaysMs) {
    if (d) await new Promise((r) => setTimeout(r, d))
    out = await sendSmsBackup(input, deps)
    if (!(out.outcome === 'nothing' && out.reason === 'error')) return out
  }
  return out
}

// ── delivery status ──────────────────────────────────────────────────────────

/** MSG91's request id and/or our own message_log id echoed back as `crqid`. */
export type DeliveryUpdate = {
  providerMessageId?: string
  crqid?: string
  status: 'delivered' | 'failed'
  reason?: string
}

export type DeliveryResult =
  | { applied: 'unknown' }
  | { applied: 'ignored' }
  | { applied: 'delivered' }
  | { applied: 'failed'; backup: { bookingId: string; event: MessageEvent } | null }

/**
 * Apply one gateway callback. Idempotent by construction: each transition is a
 * single conditional UPDATE that only the first caller can win, and only the
 * winner refunds. A replay, a second delivery of the same callback, or a callback
 * that arrives after a different outcome changes nothing. The SMS backup is
 * returned for the caller to run after it has answered the gateway — the gateway
 * only waits a few seconds.
 *
 * ── Finding the row ─────────────────────────────────────────────────────────
 * By MSG91's request id (`provider_message_id`), or by `crqid` — our own
 * message_log id, UUID-validated, WhatsApp rows only (the SMS request carries no
 * crqid). The crqid route exists for a message whose provider id we never saved
 * (the row is still `queued`, or was parked `stalled` by the sweep). A row that
 * already has a different provider id than the callback names is not touched.
 *
 * ── Which rows may move ─────────────────────────────────────────────────────
 *   sent                → delivered | failed (refund)
 *   queued / stalled    → delivered (the credit is confirmed charged) |
 *                         failed (the credit is released, once)
 *   delivered / failed  → nothing
 * "stalled" = status failed + skip_reason 'stalled' (see sweepStalledMessages).
 */
export async function applyDeliveryUpdate(db: DB, u: DeliveryUpdate): Promise<DeliveryResult> {
  const crqid = validCrqid(u.crqid)
  const byProviderId = u.providerMessageId ? eq(messageLog.providerMessageId, u.providerMessageId) : undefined
  const byCrqid = crqid ? and(eq(messageLog.id, crqid), eq(messageLog.channel, 'whatsapp')) : undefined
  if (!byProviderId && !byCrqid) return { applied: 'unknown' }

  const found = await db
    .select({
      id: messageLog.id,
      channel: messageLog.channel,
      bookingId: messageLog.bookingId,
      event: messageLog.event,
      status: messageLog.status,
      skipReason: messageLog.skipReason,
      providerMessageId: messageLog.providerMessageId,
    })
    .from(messageLog)
    .where(or(byProviderId, byCrqid))
  if (found.length === 0) return { applied: 'unknown' }
  // MSG91's own request id is authoritative: a row that has it is THE row. The
  // crqid only finds a row that has no provider id yet, and never one that
  // belongs to a different gateway message.
  const exact = found.filter((r) => u.providerMessageId && r.providerMessageId === u.providerMessageId)
  const rows = exact.length
    ? exact
    : found.filter((r) => !(u.providerMessageId && r.providerMessageId && r.providerMessageId !== u.providerMessageId))

  let result: DeliveryResult = { applied: 'ignored' }
  for (const row of rows) {
    const unconfirmed = row.status === 'queued' || (row.status === 'failed' && row.skipReason === STALLED)

    if (u.status === 'delivered') {
      const won = unconfirmed
        ? await confirmDelivered(db, row.id, row.channel as MessageChannel, u.providerMessageId)
        : (
            await db
              .update(messageLog)
              .set({ status: 'delivered' })
              .where(and(eq(messageLog.id, row.id), eq(messageLog.status, 'sent')))
              .returning({ id: messageLog.id })
          ).length > 0
      if (won) result = { applied: 'delivered' }
      continue
    }

    // The flip to failed and the refund are ONE transaction (settleFailed): if
    // the refund throws, the flip rolls back, the row keeps its state, and the
    // gateway's retry does the whole thing again.
    const won = await settleFailed(
      db,
      row.id,
      null,
      { skipReason: u.reason || 'delivery_failed' },
      'delivery failed',
      ['sent', 'queued'],
      true,
    )

    // Not ours: an earlier callback settled it (and gets to run the backup).
    if (!won) continue

    const backup =
      row.channel === 'whatsapp' && row.bookingId
        ? { bookingId: row.bookingId, event: row.event as MessageEvent }
        : null
    result = { applied: 'failed', backup }
  }
  return result
}

/**
 * A callback says an unconfirmed (`queued` or stalled) message was delivered:
 * it did go out, so the credit stays spent. Marks it delivered, saves the
 * provider id and records the charge — unless the reserve was already released,
 * in which case it records 0 and logs it. Never touches the ledger. Only the
 * first caller wins.
 */
async function confirmDelivered(db: DB, id: string, channel: MessageChannel, providerMessageId?: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const won = await tx
      .update(messageLog)
      .set({ status: 'delivered', skipReason: null, ...(providerMessageId ? { providerMessageId } : {}) })
      .where(
        and(
          eq(messageLog.id, id),
          or(eq(messageLog.status, 'queued'), and(eq(messageLog.status, 'failed'), eq(messageLog.skipReason, STALLED))),
        ),
      )
      .returning({ id: messageLog.id })
    if (!won.length) return false
    const r = await tx.execute<{ reserved: boolean; released: boolean }>(sql`
      select exists (select 1 from public.messaging_credit_ledger where message_log_id = ${id}::uuid and kind = 'reserve') as reserved,
             exists (select 1 from public.messaging_credit_ledger o
                       join public.messaging_credit_ledger rel on rel.reverses_id = o.id
                      where o.message_log_id = ${id}::uuid and o.kind = 'reserve') as released`)
    const { reserved, released } = r.rows[0]
    if (reserved && !released) {
      await tx.update(messageLog).set({ creditsCharged: creditsFor(channel) }).where(eq(messageLog.id, id))
    } else {
      console.warn(
        `[messaging] message ${id} confirmed delivered but its credit was ${reserved ? 'already released' : 'never reserved'}; needs a manual look`,
      )
    }
    return true
  })
}

// ── sweep ────────────────────────────────────────────────────────────────────

/**
 * Park messages that never reached a final state, and recover lost SMS backups.
 *
 * ── Stalled messages: never refunded here ───────────────────────────────────
 * A row is `queued` while it is being sent. One that stays `queued` has an
 * UNKNOWN outcome: the process may have died before the gateway was called, or
 * after the gateway accepted the message but before we could record it. Only the
 * first deserves a refund; the second is a message the customer has. They cannot
 * be told apart from here, so the sweep does NOT touch the ledger: it marks the
 * row `failed` with reason 'stalled', leaves the credit reserved, and logs a
 * `[messaging] STALLED` line with the ids needed to check MSG91's report.
 * Resolution:
 *   - a WhatsApp callback that echoes our crqid settles it automatically
 *     (applyDeliveryUpdate: delivered keeps the charge, failed releases it);
 *   - otherwise, after checking MSG91's report, an admin refunds a message that
 *     really did not go out with a manual `adjustment` credit. SMS stalls (SMS
 *     carries no crqid) are always manual.
 * A send that definitely FAILED is refunded immediately, not here. A stalled row
 * never triggers an SMS: the customer may already have been told.
 *
 * ── SMS backup recovery ─────────────────────────────────────────────────────
 * The backup for a CONFIRMED failed WhatsApp message runs in after(), which is
 * lost if the process dies between the failure being committed and the SMS going
 * out. The failed WhatsApp row with no SMS row beside it is the trace of that.
 * It is found by when the failure was RECORDED (updated_at), so an old booking
 * whose WhatsApp just failed still gets its SMS, and is sent once the failure is
 * `backupAfterMinutes` old (a grace so a live after() is not raced). The SMS
 * row's unique key keeps it once-only however many sweeps and webhooks overlap.
 * Failures older than a day are left alone: a confirmation arriving days late is
 * worse than none.
 *
 * Safe to run at any time and concurrently: each row is claimed FOR UPDATE SKIP
 * LOCKED and re-checked as still `queued`.
 */
export async function sweepStalledMessages(
  db: DB = ownerDb,
  opts: { olderThanMinutes?: number; backupAfterMinutes?: number; limit?: number; backupDeps?: Deps } = {},
): Promise<{ settled: number; backupsSent: number }> {
  const minutes = opts.olderThanMinutes ?? 15
  const backupAfter = opts.backupAfterMinutes ?? 2
  const limit = opts.limit ?? 200
  const stale = await db.execute<{ id: string }>(sql`
    select id from public.message_log
     where status = 'queued' and created_at < now() - make_interval(mins => ${minutes})
     order by created_at
     limit ${limit}`)

  let settled = 0
  for (const { id } of stale.rows) {
    const done = await db.transaction(async (tx) => {
      const claimed = await tx.execute<{ id: string }>(sql`
        select id from public.message_log
         where id = ${id}::uuid and status = 'queued'
           for update skip locked`)
      if (!claimed.rows[0]) return false
      const parked = await tx.execute<{ tenant_id: string; channel: string; booking_id: string | null; created_at: Date }>(sql`
        update public.message_log set status = 'failed', skip_reason = ${STALLED}
         where id = ${id}::uuid and status = 'queued'
        returning tenant_id, channel, booking_id, created_at`)
      const p = parked.rows[0]
      if (!p) return false
      console.warn(
        `[messaging] STALLED ${p.channel} message ${id} (tenant ${p.tenant_id}, booking ${p.booking_id ?? 'none'}, ` +
          `created ${new Date(p.created_at).toISOString()}): outcome unknown, credit left reserved; check MSG91's report`,
      )
      return true
    })
    if (done) settled++
  }

  const orphaned = await db.execute<{ booking_id: string; event: string }>(sql`
    select w.booking_id, w.event from public.message_log w
     where w.channel = 'whatsapp' and w.status = 'failed'
       and w.skip_reason is distinct from ${STALLED}
       and w.booking_id is not null
       and w.updated_at < now() - make_interval(mins => ${backupAfter})
       and w.updated_at > now() - interval '1 day'
       and not exists (
         select 1 from public.message_log s
          where s.booking_id = w.booking_id and s.event = w.event and s.channel = 'sms')
     order by w.updated_at
     limit ${limit}`)
  let backupsSent = 0
  for (const o of orphaned.rows) {
    const r = await sendSmsBackup({ bookingId: o.booking_id, event: o.event as MessageEvent }, opts.backupDeps)
    if (r.outcome === 'attempted' && r.attempts.some((a) => a.result === 'sent')) backupsSent++
  }
  return { settled, backupsSent }
}
