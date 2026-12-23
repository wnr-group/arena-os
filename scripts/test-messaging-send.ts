/**
 * M42 #4 — sending, credit charging and delivery callbacks, against a real
 * database and a FAKE provider (no HTTP is ever made).
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs scripts/test-messaging-send.ts
 */
import { Client } from 'pg'
import { loadEnv } from './env'

let passed = 0
let failed = 0
function check(label: string, cond: boolean, detail?: string) {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${!cond && detail ? `  → ${detail}` : ''}`)
  if (cond) passed++
  else failed++
}

async function main() {
  loadEnv()
  const { buildVars, renderSmsText, SMS_TEMPLATE_TEXT } = await import('../lib/messaging/text')
  const { parseDeliveryCallback, secretMatches } = await import('../lib/messaging/callback')
  const { ownerDb } = await import('../db')
  const { sendBookingMessage, sendSmsBackup, sendSmsBackupWithRetry, applyDeliveryUpdate, sweepStalledMessages } = await import('../lib/messaging/send')
  const { MessagingSendError } = await import('../lib/messaging/provider')
  type Provider = import('../lib/messaging/provider').MessagingProvider
  type Outbound = import('../lib/messaging/provider').OutboundMessage

  // ── SMS text: the DLT-approved wording, character for character ─────────────
  check(
    'confirmed template text is the DLT-approved wording',
    SMS_TEMPLATE_TEXT.confirmed ===
      'Dear ##var1##, thank you for booking with us. Your booking ##var2## at ##var3## for ##var4## on ##var5## is confirmed. Please show this booking ID at the venue for check-in. - ArenaOS',
  )
  check(
    'cancelled template text is the DLT-approved wording',
    SMS_TEMPLATE_TEXT.cancelled ===
      'Dear ##var1##, your booking ##var2## at ##var3## for ##var4## on ##var5## has been cancelled. This slot is no longer reserved. Please contact the venue for any queries. - ArenaOS',
  )
  const sample = buildVars({
    customerName: 'santu pramanik',
    bookingRef: 'BK-20261218-001',
    venueName: 'Playzone',
    city: 'Chennai',
    resources: ['PS5 Station 1'],
    startsAt: new Date('2026-12-18T13:00:00Z'), // 6:30 PM IST
    endsAt: new Date('2026-12-18T14:00:00Z'),
    timeZone: 'Asia/Kolkata',
  })
  check(
    'sample variables render the sample message',
    renderSmsText('confirmed', sample) ===
      'Dear Santu, thank you for booking with us. Your booking BK-20261218-001 at Playzone, Chennai for PS5 Station 1 on 18 Dec 2026, 6:30 to 7:30 PM is confirmed. Please show this booking ID at the venue for check-in. - ArenaOS',
    renderSmsText('confirmed', sample),
  )

  // ── callbacks: parsing and the shared secret ───────────────────────────────
  const parsed = parseDeliveryCallback([
    { requestId: 'a', status: 'Delivered' },
    { request_id: 'b', status: 'failed', reason: 'blocked' },
    { requestId: 'c', status: 'sent' },
    'junk',
    {},
  ])
  check('parses delivered / failed, drops interim states', parsed.map((x) => `${x.providerMessageId}:${x.status}`).join() === 'a:delivered,b:failed')
  const U1 = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b'
  const pc = parseDeliveryCallback([
    { crqid: U1, requestId: 'r1', eventName: 'delivered' }, // MSG91's documented WhatsApp report shape
    { CRQID: U1.toUpperCase(), eventName: 'failed', reason: 'blocked' },
    { crqid: 'not-a-uuid', eventName: 'delivered' }, // invalid crqid and no other id: dropped
    { crqid: "x'; drop table message_log;--", requestId: 'r2', status: 'delivered' }, // invalid crqid ignored, requestId kept
    { crqid: '', requestId: 'r3', eventName: 'sent' },
  ])
  check(
    'crqid / CRQID are read when they are UUIDs (and lower-cased); eventName is the status',
    pc.length === 3 &&
      pc[0].crqid === U1 && pc[0].providerMessageId === 'r1' && pc[0].status === 'delivered' &&
      pc[1].crqid === U1 && pc[1].providerMessageId === undefined && pc[1].status === 'failed' &&
      pc[2].crqid === undefined && pc[2].providerMessageId === 'r2',
    JSON.stringify(pc),
  )
  check('secret matches only when equal', secretMatches('s3cret', 's3cret') && !secretMatches('s3cre', 's3cret') && !secretMatches('x', 's3cret'))
  check('no configured secret refuses everything', !secretMatches('anything', undefined) && !secretMatches('', ''))

  // ── database flow with a fake provider ─────────────────────────────────────
  const owner = new Client({ connectionString: process.env.DATABASE_URL_OWNER })
  await owner.connect()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q = <T extends Record<string, any> = Record<string, any>>(s: string, p: unknown[] = []) => owner.query<T>(s, p)
  const tag = Date.now().toString(36)

  const tenantId = (
    await q<{ id: string }>(`insert into tenants (slug,name,status) values ($1,$1,'active') returning id`, [`msgsend-${tag}`])
  ).rows[0].id
  const branchId = (
    await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [tenantId])
  ).rows[0].id
  await q(`update messaging_settings set platform_enabled=true, owner_enabled=true, credit_balance=10 where tenant_id=$1`, [tenantId])
  const balance = async () =>
    (await q<{ b: number }>(`select credit_balance b from messaging_settings where tenant_id=$1`, [tenantId])).rows[0].b
  let n = 0
  const booking = async (phone: string | null = '+919876543210', optIn = true) => {
    let customerId: string | null = null
    if (phone) {
      customerId = (
        await q<{ id: string }>(`insert into customers (tenant_id,phone,sms_opt_in) values ($1,$2,$3) returning id`, [
          tenantId,
          `${phone}${n}`,
          optIn,
        ])
      ).rows[0].id
    }
    return (
      await q<{ id: string }>(
        `insert into bookings (tenant_id,branch_id,booking_number,customer_phone,customer_id) values ($1,$2,$3,$4,$5) returning id`,
        [tenantId, branchId, `T-${tag}-${n++}`, phone, customerId],
      )
    ).rows[0].id
  }
  const logRows = async (bookingId: string) =>
    (
      await q<{
        channel: string
        event: string
        status: string
        skip_reason: string | null
        credits_charged: number
        provider_message_id: string | null
      }>(
        `select channel,event,status,skip_reason,credits_charged,provider_message_id from message_log where booking_id=$1 order by channel`,
        [bookingId],
      )
    ).rows
  const ledgerCount = async (bookingId: string, kind: string) =>
    (
      await q<{ c: number }>(
        `select count(*)::int c from messaging_credit_ledger l join message_log m on m.id = l.message_log_id where m.booking_id=$1 and l.kind=$2`,
        [bookingId, kind],
      )
    ).rows[0].c
  // A release row points at its reserve, not at the message: count via reverses_id.
  const releaseCount = async (bookingId: string) =>
    (
      await q<{ c: number }>(
        `select count(*)::int c from messaging_credit_ledger r join messaging_credit_ledger o on o.id = r.reverses_id
          join message_log m on m.id = o.message_log_id where m.booking_id=$1 and r.kind='release'`,
        [bookingId],
      )
    ).rows[0].c

  function fake(opts: { waFail?: boolean; smsFail?: boolean; waConfigured?: boolean; smsConfigured?: boolean; delayMs?: number } = {}) {
    const calls = { wa: 0, sms: 0 }
    const smsSent: Outbound[] = []
    const provider: Provider = {
      isConfigured: (ch) => (ch === 'whatsapp' ? opts.waConfigured !== false : opts.smsConfigured !== false),
      async sendWhatsApp() {
        calls.wa++
        if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs))
        if (opts.waFail) throw new MessagingSendError('unreachable', 'down')
        return { providerMessageId: `wa-${tag}-${calls.wa}-${Math.random()}` }
      },
      async sendSms(m) {
        calls.sms++
        smsSent.push(m)
        if (opts.smsFail) throw new MessagingSendError('unreachable', 'down')
        return { providerMessageId: `sms-${tag}-${calls.sms}-${Math.random()}` }
      },
    }
    return { provider, calls, smsSent }
  }
  const send = (bookingId: string, p: Provider, event: 'confirmed' | 'cancelled' = 'confirmed') =>
    sendBookingMessage({ bookingId, event }, { db: ownerDb, provider: p })

  const extraTenants: string[] = []
  try {
    // happy path + repeat
    let b = await booking()
    let f = fake()
    await send(b, f.provider)
    let rows = await logRows(b)
    check(
      'WhatsApp sent: one row, 1 credit charged',
      rows.length === 1 && rows[0].status === 'sent' && rows[0].credits_charged === 1 && !!rows[0].provider_message_id && (await balance()) === 9,
    )
    await send(b, f.provider)
    await send(b, f.provider)
    check(
      'a repeat sends nothing and charges nothing',
      f.calls.wa === 1 && (await balance()) === 9 && (await ledgerCount(b, 'reserve')) === 1,
    )

    // the status guard: wrong event for the booking's state sends nothing
    const wrongCancel = await send(b, f.provider, 'cancelled')
    check('"cancelled" for a booking that is not cancelled sends nothing', wrongCancel.outcome === 'nothing' && f.calls.wa === 1)
    await q(`update bookings set status='cancelled', cancelled_at=now() where id=$1`, [b])
    const cbk = await booking()
    await q(`update bookings set status='cancelled', cancelled_at=now() where id=$1`, [cbk])
    const wrongConfirm = await send(cbk, f.provider, 'confirmed')
    check('a cancelled booking is never "confirmed"', wrongConfirm.outcome === 'nothing' && (await logRows(cbk)).length === 0)
    const pend = await booking()
    await q(`update bookings set status='pending_payment', payment_hold_expires_at=now()+interval '10 minutes' where id=$1`, [pend])
    const pf = fake()
    const pendOut = await send(pend, pf.provider)
    check('an unpaid pending_payment booking sends nothing', pendOut.outcome === 'nothing' && pf.calls.wa === 0 && (await logRows(pend)).length === 0)

    // a different event for the same booking is its own message
    await send(b, f.provider, 'cancelled')
    check('confirmed and cancelled are separate messages', (await logRows(b)).length === 2 && f.calls.wa === 2 && (await balance()) === 8)

    // concurrent double submit
    b = await booking()
    f = fake({ delayMs: 40 })
    const before = await balance()
    await Promise.all(Array.from({ length: 6 }, () => send(b, f.provider)))
    check(
      'six concurrent sends → one provider call, one charge',
      f.calls.wa === 1 && (await balance()) === before - 1 && (await ledgerCount(b, 'reserve')) === 1,
    )

    // WhatsApp fails → release → SMS for 2
    b = await booking()
    f = fake({ waFail: true })
    const b0 = await balance()
    await send(b, f.provider)
    rows = await logRows(b)
    const wa = rows.find((r) => r.channel === 'whatsapp')!
    const sms = rows.find((r) => r.channel === 'sms')!
    check(
      'WhatsApp failure is released and logged failed',
      wa.status === 'failed' && wa.credits_charged === 0 && wa.skip_reason === 'unreachable' && (await releaseCount(b)) === 1,
    )
    check('SMS backup sent for 2 credits', sms.status === 'sent' && sms.credits_charged === 2 && (await balance()) === b0 - 2)

    // provider down entirely
    b = await booking()
    f = fake({ waFail: true, smsFail: true })
    const b1 = await balance()
    const out = await send(b, f.provider)
    rows = await logRows(b)
    check(
      'provider down: no error escapes, both failed, credits whole',
      out.outcome === 'attempted' && rows.every((r) => r.status === 'failed') && (await balance()) === b1 && (await releaseCount(b)) === 2,
    )

    // fewer than 2 credits → SMS skipped
    await q(`update messaging_settings set credit_balance=1 where tenant_id=$1`, [tenantId])
    b = await booking()
    f = fake({ waFail: true })
    await send(b, f.provider)
    rows = await logRows(b)
    check(
      'WhatsApp fails with 1 credit: SMS skipped, nothing charged',
      f.calls.sms === 0 && rows.find((r) => r.channel === 'sms')?.skip_reason === 'insufficient_credits' && (await balance()) === 1,
    )

    // zero credits → WhatsApp skipped, no SMS
    await q(`update messaging_settings set credit_balance=0 where tenant_id=$1`, [tenantId])
    b = await booking()
    f = fake()
    await send(b, f.provider)
    rows = await logRows(b)
    check(
      'no credits: skipped, nothing sent',
      f.calls.wa === 0 && f.calls.sms === 0 && rows.length === 1 && rows[0].status === 'skipped' && rows[0].skip_reason === 'insufficient_credits',
    )
    await q(`update messaging_settings set credit_balance=10 where tenant_id=$1`, [tenantId])

    // switches
    await q(`update messaging_settings set owner_enabled=false where tenant_id=$1`, [tenantId])
    b = await booking()
    f = fake()
    await send(b, f.provider)
    check('owner switch off: skipped "disabled", nothing sent', f.calls.wa === 0 && (await logRows(b))[0].skip_reason === 'disabled')
    await q(`update messaging_settings set owner_enabled=true, platform_enabled=false where tenant_id=$1`, [tenantId])
    b = await booking()
    await send(b, f.provider)
    check('platform switch off: skipped "disabled", nothing sent', f.calls.wa === 0 && (await logRows(b))[0].skip_reason === 'disabled')
    await q(`update messaging_settings set platform_enabled=true where tenant_id=$1`, [tenantId])

    // opt-out, no phone
    b = await booking('+919000000001', false)
    f = fake()
    await send(b, f.provider)
    check(
      'opted-out customer: skipped, nothing sent or charged',
      f.calls.wa === 0 && (await logRows(b))[0].skip_reason === 'opted_out' && (await ledgerCount(b, 'reserve')) === 0,
    )
    // A walk-in / staff-entered booking has a phone but NO customer_id. The same
    // number may belong to a customer who opted out, and that must still count.
    const walkin = async (phoneTyped: string, customerPhone: string | null, optIn: boolean) => {
      if (customerPhone) await q(`insert into customers (tenant_id,phone,sms_opt_in) values ($1,$2,$3)`, [tenantId, customerPhone, optIn])
      return (
        await q<{ id: string }>(
          `insert into bookings (tenant_id,branch_id,booking_number,customer_phone) values ($1,$2,$3,$4) returning id`,
          [tenantId, branchId, `T-${tag}-${n++}`, phoneTyped],
        )
      ).rows[0].id
    }
    b = await walkin('+919100000001', '+919100000001', false)
    f = fake()
    await send(b, f.provider)
    check(
      'walk-in (no customer_id) whose phone belongs to an opted-out customer: skipped, nothing sent or charged',
      f.calls.wa === 0 && f.calls.sms === 0 && (await logRows(b))[0].skip_reason === 'opted_out' && (await ledgerCount(b, 'reserve')) === 0,
    )
    b = await walkin('9100000002', '+919100000002', false) // typed without +91, stored E.164
    f = fake()
    await send(b, f.provider)
    check('…matched through phone normalisation (9100000002 = +919100000002)', f.calls.wa === 0 && (await logRows(b))[0].skip_reason === 'opted_out')
    b = await walkin('+919100000003', '+919100000003', true)
    f = fake()
    await send(b, f.provider)
    check('walk-in whose matching customer is opted IN: sent', f.calls.wa === 1)
    b = await walkin('+919100000004', null, true)
    f = fake()
    await send(b, f.provider)
    check('walk-in with no matching customer at all: sent', f.calls.wa === 1)

    b = await booking(null)
    const np = await send(b, f.provider)
    check('no phone: nothing logged or sent', np.outcome === 'nothing' && (await logRows(b)).length === 0)

    // not configured
    b = await booking()
    f = fake({ waConfigured: false, smsConfigured: false })
    const b2 = await balance()
    await send(b, f.provider)
    check(
      'not configured: fails closed, nothing sent, nothing charged',
      f.calls.wa + f.calls.sms === 0 && (await balance()) === b2 && (await logRows(b)).every((r) => r.skip_reason === 'not_configured'),
    )
    b = await booking()
    f = fake({ waConfigured: false })
    await send(b, f.provider)
    check('WhatsApp not configured falls to SMS', f.calls.sms === 1 && (await logRows(b)).find((r) => r.channel === 'sms')?.status === 'sent')

    // what the SMS is built from: the branch's city, the customer, every slot
    {
      await q(`update messaging_settings set credit_balance=20 where tenant_id=$1`, [tenantId]) // three SMS at 2 credits each
      await q(`update branches set city='Chennai' where id=$1`, [branchId])
      const typeId = (await q<{ id: string }>(`insert into resource_types (tenant_id,name,hourly_rate) values ($1,'Table','100.00') returning id`, [tenantId])).rows[0].id
      const res = async (name: string) =>
        (await q<{ id: string }>(`insert into resources (tenant_id,branch_id,resource_type_id,name) values ($1,$2,$3,$4) returning id`, [tenantId, branchId, typeId, name])).rows[0].id
      const r1 = await res(`PS5 Station 1`)
      const r2 = await res(`PS5 Station 2`)
      const bk = (
        await q<{ id: string }>(
          `insert into bookings (tenant_id,branch_id,booking_number,customer_name,customer_phone) values ($1,$2,$3,'santu pramanik','9876543210') returning id`,
          [tenantId, branchId, `T-${tag}-${n++}`],
        )
      ).rows[0].id
      const slot = (rid: string, name: string, from: string, to: string) =>
        q(
          `insert into booking_slots (tenant_id,booking_id,resource_id,starts_at,ends_at,rate_applied,slot_total,resource_name,resource_type_name)
           values ($1,$2,$3,$4,$5,'100.00','100.00',$6,'Table')`,
          [tenantId, bk, rid, from, to, name],
        )
      await slot(r1, 'PS5 Station 1', '2026-12-18T13:00:00Z', '2026-12-18T14:00:00Z') // 6:30-7:30 PM IST
      await slot(r2, 'PS5 Station 2', '2026-12-18T14:00:00Z', '2026-12-18T15:00:00Z') // 7:30-8:30 PM IST
      const varsOf = (m: Outbound) =>
        buildVars({ customerName: m.customerName, bookingRef: m.bookingRef, venueName: m.businessName, city: m.city, resources: m.resources, startsAt: m.startsAt, endsAt: m.endsAt, timeZone: m.timeZone })
      const fs = fake({ waConfigured: false })
      await send(bk, fs.provider)
      const m = fs.smsSent[0]
      const v = m && varsOf(m)
      check('SMS: bookingId, city, customer and both resources reach the provider', !!m && m.bookingId === bk && m.city === 'Chennai' && m.customerName === 'santu pramanik' && m.resources.join() === 'PS5 Station 1,PS5 Station 2', JSON.stringify(m))
      check(
        'SMS vars: first name, "venue, city", first resource +1, first start to last end',
        !!v && v.var1 === 'Santu' && v.var3 === `msgsend-${tag}, Chennai` && v.var4 === 'PS5 Station 1 +1' && v.var5 === '18 Dec 2026, 6:30 to 8:30 PM',
        JSON.stringify(v),
      )

      // a cancelled booking still names its resource and time (slots are kept, inactive)
      await q(`update bookings set status='cancelled', cancelled_at=now() where id=$1`, [bk])
      await q(`update booking_slots set active=false where booking_id=$1`, [bk])
      const fc2 = fake({ waConfigured: false })
      await send(bk, fc2.provider, 'cancelled')
      const cv = fc2.smsSent[0] && varsOf(fc2.smsSent[0])
      check('cancelled SMS still has the resource and time', !!cv && cv.var4 === 'PS5 Station 1 +1' && cv.var5 === '18 Dec 2026, 6:30 to 8:30 PM', JSON.stringify(cv))

      // no city set → venue name alone
      await q(`update branches set city=null where id=$1`, [branchId])
      const bk2 = await booking()
      const fn = fake({ waConfigured: false })
      await send(bk2, fn.provider)
      check('no city: var3 is the venue name alone', !!fn.smsSent[0] && varsOf(fn.smsSent[0]).var3 === `msgsend-${tag}`, JSON.stringify(fn.smsSent[0] && varsOf(fn.smsSent[0])))
    }

    // callbacks
    b = await booking()
    f = fake()
    await send(b, f.provider)
    const waId = (await logRows(b))[0].provider_message_id!
    const b3 = await balance()
    const d1 = await applyDeliveryUpdate(ownerDb, { providerMessageId: waId, status: 'delivered' })
    const d2 = await applyDeliveryUpdate(ownerDb, { providerMessageId: waId, status: 'delivered' })
    check(
      'delivered callback applies once, replay ignored',
      d1.applied === 'delivered' && d2.applied === 'ignored' && (await logRows(b))[0].status === 'delivered',
    )
    const late = await applyDeliveryUpdate(ownerDb, { providerMessageId: waId, status: 'failed' })
    check('a failure after delivered is ignored: no refund, no backup', late.applied === 'ignored' && (await balance()) === b3)
    check(
      'unknown id is reported unknown, changes nothing',
      (await applyDeliveryUpdate(ownerDb, { providerMessageId: 'forged-id', status: 'failed' })).applied === 'unknown',
    )

    b = await booking()
    f = fake()
    await send(b, f.provider)
    const id2 = (await logRows(b))[0].provider_message_id!
    const b4 = await balance()
    const results = await Promise.all(
      Array.from({ length: 5 }, () => applyDeliveryUpdate(ownerDb, { providerMessageId: id2, status: 'failed', reason: 'blocked' })),
    )
    check(
      'five concurrent failure callbacks → refunded once, one backup',
      results.filter((r) => r.applied === 'failed').length === 1 && (await balance()) === b4 + 1 && (await releaseCount(b)) === 1,
    )
    const won = results.find((r) => r.applied === 'failed') as { backup: { bookingId: string; event: 'confirmed' } }
    check('the failure names the booking for the SMS backup', won.backup.bookingId === b)
    await sendSmsBackup(won.backup, { db: ownerDb, provider: f.provider })
    await sendSmsBackup(won.backup, { db: ownerDb, provider: f.provider })
    await applyDeliveryUpdate(ownerDb, { providerMessageId: id2, status: 'failed' })
    check(
      'backup runs once however often it is triggered',
      f.calls.sms === 1 && (await balance()) === b4 - 1 && (await ledgerCount(b, 'reserve')) === 2,
    )

    // ── failure paths: a write that throws must never strand a credit ────────
    // Faults are injected with short-lived triggers scoped to THIS tenant, so
    // nothing else on the database is affected.
    const inject = async (name: string, table: string, when: string) => {
      await q(`create or replace function public.${name}() returns trigger language plpgsql as $f$ begin raise exception 'injected fault'; end $f$`)
      await q(`create trigger ${name} before ${when.startsWith('update') ? 'update' : 'insert'} on public.${table} for each row when (${when.replace(/^update:|^insert:/, '')}) execute function public.${name}()`)
    }
    const clear = async (name: string, table: string) => {
      await q(`drop trigger if exists ${name} on public.${table}`)
      await q(`drop function if exists public.${name}()`)
    }

    // A. a late failure callback whose refund throws: the flip must roll back
    {
      const bk = await booking()
      const fa = fake()
      await send(bk, fa.provider)
      const pid = (await logRows(bk))[0].provider_message_id!
      const before = await balance()
      await inject('tst_fail_release', 'messaging_credit_ledger', `insert:new.kind = 'release' and new.tenant_id = '${tenantId}'`)
      let threw = false
      try {
        await applyDeliveryUpdate(ownerDb, { providerMessageId: pid, status: 'failed', reason: 'blocked' })
      } catch {
        threw = true
      }
      await clear('tst_fail_release', 'messaging_credit_ledger')
      check('callback whose refund throws: the error surfaces (so the gateway retries)', threw)
      check('…the row is still `sent`, not stranded as failed', (await logRows(bk))[0].status === 'sent')
      check('…and the credit is still held, untouched', (await balance()) === before)
      const retry = await applyDeliveryUpdate(ownerDb, { providerMessageId: pid, status: 'failed', reason: 'blocked' })
      check('the gateway retry then settles it: failed, with the SMS backup', retry.applied === 'failed' && retry.backup?.bookingId === bk)
      check('…refunded exactly once', (await balance()) === before + 1 && (await releaseCount(bk)) === 1)
    }

    // B. the write that records a send throws AFTER the gateway accepted it
    let stuckB = ''
    let stuckC = ''
    {
      const bk = await booking()
      stuckB = bk
      const fb = fake()
      const before = await balance()
      await inject('tst_fail_sent', 'message_log', `update:new.status = 'sent' and new.tenant_id = '${tenantId}'`)
      const out = await send(bk, fb.provider)
      await clear('tst_fail_sent', 'message_log')
      check(
        'gateway accepted it but recording failed: reported as sent, not as a send failure',
        out.outcome === 'attempted' && out.attempts.length === 1 && out.attempts[0].result === 'sent',
      )
      check('…no SMS went out on top of it', fb.calls.wa === 1 && fb.calls.sms === 0)
      check('…and the credit was NOT refunded (the message did go)', (await balance()) === before - 1 && (await releaseCount(bk)) === 0)
      check('…the row waits as queued for the sweep', (await logRows(bk))[0].status === 'queued')
    }

    // C. a failed send whose refund throws: nothing half-settled, credit held
    {
      const bk = await booking()
      stuckC = bk
      const fc = fake({ waFail: true })
      const before = await balance()
      await inject('tst_fail_release', 'messaging_credit_ledger', `insert:new.kind = 'release' and new.tenant_id = '${tenantId}'`)
      const out = await send(bk, fc.provider)
      await clear('tst_fail_release', 'messaging_credit_ledger')
      check('refund throws on a failed send: nothing half-settled', out.outcome === 'nothing' && out.reason === 'error')
      const rows = await logRows(bk)
      check('…the row is still queued and the credit still held', rows[0].status === 'queued' && (await balance()) === before - 1)
      const again = await send(bk, fake().provider)
      check('…a plain retry only sees a duplicate (this is why the sweep exists)', again.outcome === 'attempted' && again.attempts[0].result === 'duplicate')
    }

    // D. the sweep parks B and C as stalled — and refunds NOTHING (outcome unknown)
    const fd = fake()
    {
      const before = await balance()
      const young = await sweepStalledMessages(ownerDb, { olderThanMinutes: 60, backupAfterMinutes: 100000, backupDeps: { db: ownerDb, provider: fd.provider } })
      check('the sweep leaves recent rows alone', young.settled === 0 && (await balance()) === before)
      const swept = await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 100000, backupDeps: { db: ownerDb, provider: fd.provider } })
      check('the sweep parks the stranded rows', swept.settled >= 2)
      check('…and refunds nothing: balance unchanged, no release rows', (await balance()) === before && (await releaseCount(stuckB)) === 0 && (await releaseCount(stuckC)) === 0, `before=${before} after=${await balance()}`)
      const stuck = await q<{ n: number }>(`select count(*)::int n from message_log where tenant_id=$1 and status='queued'`, [tenantId])
      check('…no row is left queued', stuck.rows[0].n === 0)
      for (const [label, id] of [['B (accepted, unrecorded)', stuckB], ['C (failed send, refund threw)', stuckC]] as const) {
        const r = (await logRows(id))[0]
        check(`…${label}: failed/"stalled", charge not written, reserve still held`, r.status === 'failed' && r.skip_reason === 'stalled' && r.credits_charged === 0 && (await ledgerCount(id, 'reserve')) === 1)
      }
      check('…a stalled row triggers no SMS', fd.calls.sms === 0 && (await logRows(stuckB)).length === 1 && (await logRows(stuckC)).length === 1)
      const second = await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 100000, backupDeps: { db: ownerDb, provider: fd.provider } })
      check('running the sweep again changes nothing', second.settled === 0 && (await balance()) === before && fd.calls.sms === 0)
    }

    // D2. callbacks settle stalled / queued rows through the crqid (our message_log id)
    {
      const rowId = async (bk: string, channel = 'whatsapp') =>
        (await q<{ id: string }>(`select id from message_log where booking_id=$1 and channel=$2`, [bk, channel])).rows[0].id
      const idB = await rowId(stuckB)
      const idC = await rowId(stuckC)
      const bal0 = await balance()

      check('an invalid crqid matches nothing', (await applyDeliveryUpdate(ownerDb, { crqid: 'not-a-uuid', status: 'delivered' })).applied === 'unknown')
      check('a well-formed but unknown crqid matches nothing', (await applyDeliveryUpdate(ownerDb, { crqid: '00000000-0000-4000-8000-000000000000', status: 'failed' })).applied === 'unknown')
      check('…and changed no row or ledger entry', (await logRows(stuckB))[0].status === 'failed' && (await balance()) === bal0)

      // B: it really was delivered → keeps the charge, saves the provider id, no ledger change
      const dB = await applyDeliveryUpdate(ownerDb, { crqid: idB.toUpperCase(), providerMessageId: `late-${tag}-B`, status: 'delivered' })
      const rB = (await logRows(stuckB))[0]
      check('crqid callback delivers a stalled row', dB.applied === 'delivered' && rB.status === 'delivered' && rB.skip_reason === null)
      check('…saves the provider message id', rB.provider_message_id === `late-${tag}-B`)
      check('…records the 1-credit charge, ledger untouched', rB.credits_charged === 1 && (await balance()) === bal0 && (await ledgerCount(stuckB, 'reserve')) === 1 && (await releaseCount(stuckB)) === 0)
      const dup = await Promise.all([1, 2, 3].map(() => applyDeliveryUpdate(ownerDb, { crqid: idB, status: 'delivered' })))
      check('duplicate delivered callbacks change nothing', dup.every((r) => r.applied === 'ignored') && (await balance()) === bal0)
      const lateFail = await applyDeliveryUpdate(ownerDb, { crqid: idB, providerMessageId: `late-${tag}-B`, status: 'failed' })
      check('a late failure cannot overwrite a delivered message', lateFail.applied === 'ignored' && (await logRows(stuckB))[0].status === 'delivered' && (await balance()) === bal0)
      const viaPid = await applyDeliveryUpdate(ownerDb, { providerMessageId: `late-${tag}-B`, status: 'failed' })
      check('…nor by provider id', viaPid.applied === 'ignored' && (await logRows(stuckB))[0].status === 'delivered')

      // C: MSG91 reports it failed → the credit is released once, backup offered once
      const fails = await Promise.all(Array.from({ length: 5 }, () => applyDeliveryUpdate(ownerDb, { crqid: idC, status: 'failed', reason: 'blocked' })))
      check('five concurrent crqid failure callbacks on a stalled row: one wins', fails.filter((r) => r.applied === 'failed').length === 1)
      check('…refunded exactly once', (await balance()) === bal0 + 1 && (await releaseCount(stuckC)) === 1)
      const rC = (await logRows(stuckC))[0]
      check('…now a confirmed failure (reason replaces "stalled")', rC.status === 'failed' && rC.skip_reason === 'blocked')
      const winner = fails.find((r) => r.applied === 'failed') as { backup: { bookingId: string; event: 'confirmed' } | null }
      check('…and its SMS backup is offered', winner.backup?.bookingId === stuckC)
      const dB2 = await applyDeliveryUpdate(ownerDb, { crqid: idC, status: 'delivered' })
      check('a delivered callback after a confirmed failure is ignored', dB2.applied === 'ignored' && (await logRows(stuckC))[0].status === 'failed')

      // a crqid can never steer onto a row that has a different provider id, or override an exact match
      const bx = await booking()
      await send(bx, fake().provider)
      const rx = (await logRows(bx))[0]
      const by = await booking()
      await send(by, fake().provider)
      const idY = await rowId(by)
      const bx2 = await applyDeliveryUpdate(ownerDb, { crqid: idY, providerMessageId: rx.provider_message_id!, status: 'delivered' })
      check(
        'the provider id wins over a mismatched crqid: only that message changes',
        bx2.applied === 'delivered' && (await logRows(bx))[0].status === 'delivered' && (await logRows(by))[0].status === 'sent',
      )
      const mism = await applyDeliveryUpdate(ownerDb, { crqid: idY, providerMessageId: 'someone-elses-id', status: 'delivered' })
      check('a crqid cannot steer onto a row that already has a different provider id', mism.applied === 'ignored' && (await logRows(by))[0].status === 'sent')

      // SMS rows are never matched by crqid (the SMS request carries none)
      const bs = await booking()
      await inject('tst_fail_sent', 'message_log', `update:new.status = 'sent' and new.tenant_id = '${tenantId}'`)
      const fs2 = fake({ waConfigured: false })
      await send(bs, fs2.provider)
      await clear('tst_fail_sent', 'message_log')
      const idS = await rowId(bs, 'sms')
      const sbal = await balance()
      check('SMS accepted but unrecorded: queued, 2 credits held', (await logRows(bs))[0].status === 'queued')
      await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 100000, backupDeps: { db: ownerDb, provider: fd.provider } })
      const sr = (await logRows(bs))[0]
      check('SMS stalled row is parked, NOT refunded', sr.status === 'failed' && sr.skip_reason === 'stalled' && (await balance()) === sbal && (await releaseCount(bs)) === 0)
      const bySms = await applyDeliveryUpdate(ownerDb, { crqid: idS, status: 'failed' })
      check('a crqid never matches an SMS row', bySms.applied === 'unknown' && (await logRows(bs))[0].skip_reason === 'stalled' && (await balance()) === sbal)

      // a `queued` row (not yet swept) is also settled by crqid
      const bq = await booking()
      await inject('tst_fail_sent', 'message_log', `update:new.status = 'sent' and new.tenant_id = '${tenantId}'`)
      await send(bq, fake().provider)
      await clear('tst_fail_sent', 'message_log')
      const idQ = await rowId(bq)
      const dq = await applyDeliveryUpdate(ownerDb, { crqid: idQ, providerMessageId: `q-${tag}`, status: 'delivered' })
      const rq = (await logRows(bq))[0]
      check('crqid callback settles a still-queued row: delivered, provider id saved, 1 credit', dq.applied === 'delivered' && rq.status === 'delivered' && rq.provider_message_id === `q-${tag}` && rq.credits_charged === 1)
      const sw = await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 100000, backupDeps: { db: ownerDb, provider: fd.provider } })
      check('…and the sweep leaves it alone', (await logRows(bq))[0].status === 'delivered' && sw.settled === 0)
    }

    // E. a late failure whose SMS backup was lost with the process: the sweep sends it, once
    await q(`update messaging_settings set credit_balance=60 where tenant_id=$1`, [tenantId]) // earlier sections held credits
    {
      const bk = await booking()
      await send(bk, fake({ waFail: true, smsConfigured: false }).provider)
      // The process died before the backup ran: a failed WhatsApp row, no SMS row.
      await q(`delete from message_log where booking_id=$1 and channel='sms'`, [bk])
      const fe = fake()
      const swept = await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fe.provider } })
      check('the sweep sends the lost SMS backup', swept.backupsSent >= 1 && fe.calls.sms >= 1 && fe.calls.wa === 0, JSON.stringify(swept))
      const rows = await logRows(bk)
      check('…the booking now has its SMS row', rows.some((r) => r.channel === 'sms' && r.status === 'sent'), JSON.stringify(rows))
      const smsBefore = fe.calls.sms
      await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fe.provider } })
      check('…running the sweep again sends nothing more', fe.calls.sms === smsBefore)
    }

    // F. SMS fallback recovery
    {
      // a recent failure on an OLD booking still gets its SMS (window = when it failed)
      const bk = await booking()
      await send(bk, fake({ waFail: true, smsConfigured: false }).provider)
      await q(`delete from message_log where booking_id=$1 and channel='sms'`, [bk])
      await q(`update message_log set created_at = now() - interval '3 days' where booking_id=$1`, [bk]) // bumps updated_at to now
      const ff = fake()
      const sw = await sweepStalledMessages(ownerDb, { olderThanMinutes: 15, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: ff.provider } })
      check('a 3-day-old booking whose WhatsApp just failed still gets its SMS', sw.backupsSent >= 1 && (await logRows(bk)).some((r) => r.channel === 'sms' && r.status === 'sent'))

      // …but a failure recorded more than a day ago does not
      const bo = await booking()
      await send(bo, fake({ waFail: true, smsConfigured: false }).provider)
      await q(`delete from message_log where booking_id=$1 and channel='sms'`, [bo])
      await q(`alter table message_log disable trigger trg_message_log_updated`)
      await q(`update message_log set updated_at = now() - interval '2 days' where booking_id=$1`, [bo])
      await q(`alter table message_log enable trigger trg_message_log_updated`)
      await sweepStalledMessages(ownerDb, { olderThanMinutes: 15, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fake().provider } })
      check('a failure recorded over a day ago is left alone', !(await logRows(bo)).some((r) => r.channel === 'sms'))

      // the grace period: a failure only seconds old is left to its live after()
      const bg = await booking()
      await send(bg, fake({ waFail: true, smsConfigured: false }).provider)
      await q(`delete from message_log where booking_id=$1 and channel='sms'`, [bg])
      await sweepStalledMessages(ownerDb, { olderThanMinutes: 15, backupDeps: { db: ownerDb, provider: fake().provider } })
      check('a failure only seconds old is left to the live callback task (2-minute grace)', !(await logRows(bg)).some((r) => r.channel === 'sms'))
      await sendSmsBackup({ bookingId: bg, event: 'confirmed' }, { db: ownerDb, provider: fake().provider }) // the live task, so later sweeps count only their own

      // a confirmed callback failure → SMS; the task is lost → the next sweep sends it; repeats send nothing
      const bc = await booking()
      await send(bc, fake().provider)
      const pidC = (await logRows(bc))[0].provider_message_id!
      const before = await balance()
      const cb = await applyDeliveryUpdate(ownerDb, { providerMessageId: pidC, status: 'failed', reason: 'blocked' })
      check('a confirmed WhatsApp failure callback offers the SMS backup', cb.applied === 'failed' && cb.backup?.bookingId === bc)
      const fl = fake()
      const sw1 = await sweepStalledMessages(ownerDb, { olderThanMinutes: 15, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fl.provider } }) // after() was lost
      const sw2 = await sweepStalledMessages(ownerDb, { olderThanMinutes: 15, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fl.provider } })
      check('the lost after() is recovered by the next sweep; a repeat sweep sends nothing more', sw1.backupsSent >= 1 && sw2.backupsSent === 0 && fl.calls.sms === 1)
      check('WhatsApp 1 credit refunded, SMS 2 charged, once', (await balance()) === before + 1 - 2 && (await ledgerCount(bc, 'reserve')) === 2)

      // webhook retries + after() + two cron runs all at once → one SMS, one SMS reservation
      const bz = await booking()
      await send(bz, fake().provider)
      const pidZ = (await logRows(bz))[0].provider_message_id!
      const fz = fake({ delayMs: 30 })
      const opts = { olderThanMinutes: 15, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fz.provider } }
      await Promise.all([
        ...Array.from({ length: 4 }, async () => {
          const r = await applyDeliveryUpdate(ownerDb, { providerMessageId: pidZ, status: 'failed', reason: 'blocked' })
          if (r.applied === 'failed' && r.backup) await sendSmsBackupWithRetry(r.backup, { db: ownerDb, provider: fz.provider })
        }),
        sweepStalledMessages(ownerDb, opts),
        sweepStalledMessages(ownerDb, opts),
      ])
      await sweepStalledMessages(ownerDb, opts)
      const smsRows = (await logRows(bz)).filter((r) => r.channel === 'sms')
      const smsReserves = (
        await q<{ c: number }>(`select count(*)::int c from messaging_credit_ledger l join message_log m on m.id=l.message_log_id where m.booking_id=$1 and m.channel='sms' and l.kind='reserve'`, [bz])
      ).rows[0].c
      check('concurrent callbacks, retries and sweeps: exactly one SMS, one SMS row, one SMS reservation', fz.calls.sms === 1 && smsRows.length === 1 && smsReserves === 1, `sms=${fz.calls.sms} rows=${smsRows.length} reserves=${smsReserves}`)

      // the retry wrapper only retries "could not even try", never a duplicate
      const rr = await sendSmsBackupWithRetry({ bookingId: bz, event: 'confirmed' }, { db: ownerDb, provider: fz.provider }, [0, 1])
      check('retrying an already-sent backup is a duplicate, not a second SMS', rr.outcome === 'attempted' && fz.calls.sms === 1)
    }

    // ── a mixed run on a properly funded tenant: the ledger must add up ─────
    const M = (await q<{ id: string }>(`insert into tenants (slug,name,status) values ($1,$1,'active') returning id`, [`msgmix-${tag}`])).rows[0].id
    const N = (await q<{ id: string }>(`insert into tenants (slug,name,status) values ($1,$1,'active') returning id`, [`msgother-${tag}`])).rows[0].id
    extraTenants.push(M, N)
    const mBranch = (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [M])).rows[0].id
    const admin = (await q<{ id: string }>(`insert into users (email,password_hash,is_platform_admin) values ($1,'x',true) returning id`, [`pa-${tag}@msgsend.test`])).rows[0].id
    await q(`update messaging_settings set platform_enabled=true, owner_enabled=true where tenant_id=$1`, [M])
    await q(`select * from messaging_credit($1,'top_up',20,200,$2,'pa@x.test',null,$3)`, [M, admin, `k-${tag}`])
    const mBooking = async () =>
      (await q<{ id: string }>(`insert into bookings (tenant_id,branch_id,booking_number,customer_phone) values ($1,$2,$3,'+919876500000') returning id`, [M, mBranch, `M-${tag}-${n++}`])).rows[0].id
    const mixed: string[] = []
    for (const opts of [{}, { waFail: true }, { waFail: true, smsFail: true }, {}, { waFail: true }]) {
      const id = await mBooking()
      mixed.push(id)
      await send(id, fake(opts).provider)
      await send(id, fake(opts).provider) // retry of every one
    }
    // a late failure on a sent message, replayed
    const lateId = mixed[0]
    const providerId = (await q<{ p: string }>(`select provider_message_id p from message_log where booking_id=$1 and channel='whatsapp'`, [lateId])).rows[0].p
    const lateF = fake()
    for (let i = 0; i < 3; i++) {
      const r = await applyDeliveryUpdate(ownerDb, { providerMessageId: providerId, status: 'failed' })
      if (r.applied === 'failed' && r.backup) await sendSmsBackup(r.backup, { db: ownerDb, provider: lateF.provider })
    }
    // an accepted-but-unrecorded WhatsApp message, parked by the sweep, then confirmed by its crqid
    {
      const sb = await mBooking()
      await inject('tst_fail_sent', 'message_log', `update:new.status = 'sent' and new.tenant_id = '${M}'`)
      await send(sb, fake().provider)
      await clear('tst_fail_sent', 'message_log')
      await sweepStalledMessages(ownerDb, { olderThanMinutes: 0, backupAfterMinutes: 0, backupDeps: { db: ownerDb, provider: fake().provider } })
      const sid = (await q<{ id: string }>(`select id from message_log where booking_id=$1 and channel='whatsapp'`, [sb])).rows[0].id
      for (let i = 0; i < 3; i++) await applyDeliveryUpdate(ownerDb, { crqid: sid, providerMessageId: `mix-${tag}`, status: 'delivered' })
    }
    const led = (await q<{ s: number }>(`select coalesce(sum(credits),0)::int s from messaging_credit_ledger where tenant_id=$1`, [M])).rows[0].s
    const bal = (await q<{ b: number }>(`select credit_balance b from messaging_settings where tenant_id=$1`, [M])).rows[0].b
    const charged = (await q<{ c: number }>(`select coalesce(sum(credits_charged),0)::int c from message_log where tenant_id=$1`, [M])).rows[0].c
    check('mixed run: ledger sum equals the balance', led === bal, `ledger=${led} balance=${bal}`)
    check('mixed run: credits spent equal credits charged on delivered/sent messages', 20 - bal === charged, `spent=${20 - bal} charged=${charged}`)
    check('mixed run: balance never negative', bal >= 0)

    // ── cross-tenant isolation under arena_app ──────────────────────────────
    const nUser = (await q<{ id: string }>(`insert into users (email,password_hash) values ($1,'x') returning id`, [`n-${tag}@msgsend.test`])).rows[0].id
    const nBranch = (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [N])).rows[0].id
    await q(`insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,$3,'owner','active','o')`, [N, nUser, nBranch])
    const app = new Client({ connectionString: process.env.DATABASE_URL })
    await app.connect()
    try {
      await app.query('begin')
      await app.query(`select set_config('app.user_id',$1,true)`, [nUser])
      const seen = await app.query(`select (select count(*) from message_log where tenant_id=$1)::int l, (select count(*) from messaging_credit_ledger where tenant_id=$1)::int g, (select count(*) from messaging_settings where tenant_id=$1)::int s`, [M])
      check("another business's owner sees none of this tenant's log, ledger or settings", seen.rows[0].l === 0 && seen.rows[0].g === 0 && seen.rows[0].s === 0)
    } finally {
      await app.query('rollback').catch(() => {})
      await app.end()
    }
  } finally {
    for (const t of extraTenants) await q(`delete from tenants where id=$1`, [t]).catch((e) => console.log('cleanup:', e.message))
    await q(`delete from users where email like $1`, [`%-${tag}@msgsend.test`]).catch(() => {})
    await q(`delete from tenants where id=$1`, [tenantId]).catch((e) => console.log('cleanup:', e.message))
    await owner.end()
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
