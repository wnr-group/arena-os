/**
 * M44 #3 — void leaves no loose ends.
 *
 *   promo      a voided booking invoice returns its promo use (uses back to the right number)
 *   advance    refund + void + re-bill: a refunded tender is NOT re-applied; a never-reached
 *              tender is applied exactly once
 *   deposit    same for a paid online deposit
 *   flag       deposit_review_required clears when the money has gone back, and NOT while a
 *              different deposit is still owed
 *   free hours not tested: nothing in billing consumes customer_memberships.free_hours_used
 *              yet (lib/billing/membership-benefit.ts "free_hours is carried, not spent"), so
 *              there is nothing for a void to reverse.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-void-loose-ends.ts
 */
import { createHash, randomBytes } from 'node:crypto'
import { Pool } from 'pg'
import { loadEnv } from './env'
import { allowFarBookings } from './booking-window-fixture'

let pass = 0
let fail = 0
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${cond ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (cond) pass++
  else fail++
}
const TZ = 'Asia/Kolkata'

async function main() {
  loadEnv()
  process.env.ARENA_ALLOW_TEST_NOW = '1'
  process.env.ARENA_TEST_NOW = '2048-01-01T00:00:00Z'
  const { createBooking, setBookingStatus } = await import('../lib/actions/bookings')
  const { issueInvoiceForBooking } = await import('../lib/billing/invoice')
  const { completeBookingIfFullySettled } = await import('../lib/booking/service')
  const { refundPayment, voidInvoice } = await import('../lib/actions/refunds')
  const { withUser } = await import('../db')

  const owner = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const tag = randomBytes(3).toString('hex')
  const g = globalThis as { __ARENA_TEST_SESSION?: string; __ARENA_TEST_HEADERS?: Record<string, string> }

  async function makeTenant(industry: 'recording_studio' | 'gaming_cafe') {
    const slug = `looseends-${industry.replace(/_/g, '')}-${tag}`
    const tenantId = (await owner.query<{ id: string }>(
      `insert into tenants (slug,name,status,timezone,industry) values ($1,$2,'active',$3,$4) returning id`,
      [slug, `${slug} co`, TZ, industry])).rows[0].id
    await allowFarBookings((t, p) => owner.query(t, p), tenantId)
    const branchId = (await owner.query<{ id: string }>(
      `insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [tenantId])).rows[0].id
    const rt = (await owner.query<{ id: string }>(
      `insert into resource_types (tenant_id,name,hourly_rate) values ($1,'Room','500.00') returning id`, [tenantId])).rows[0].id
    const resourceId = (await owner.query<{ id: string }>(
      `insert into resources (tenant_id,branch_id,resource_type_id,name,status) values ($1,$2,$3,'R1','available') returning id`,
      [tenantId, branchId, rt])).rows[0].id
    const userId = (await owner.query<{ id: string }>(
      `insert into users (email,password_hash,full_name) values ($1,'x','Owner') returning id`,
      [`owner-${industry}-${tag}@example.test`])).rows[0].id
    await owner.query(`insert into memberships (tenant_id,user_id,role,status,full_name) values ($1,$2,'owner','active','Owner')`, [tenantId, userId])
    const token = randomBytes(32).toString('hex')
    await owner.query(`insert into sessions (id,user_id,expires_at) values ($1,$2,now() + interval '1 day')`, [createHash('sha256').update(token).digest('hex'), userId])
    return { tenantId, slug, branchId, resourceId, userId, token }
  }
  type T = Awaited<ReturnType<typeof makeTenant>>
  const as = (t: T) => {
    g.__ARENA_TEST_HEADERS = { 'x-tenant-slug': t.slug }
    g.__ARENA_TEST_SESSION = t.token
  }

  let daySeq = 0
  let phoneSeq = 0
  async function mkBooking(t: T, checkIn: boolean, advance: { method: string; amount: number }[] = []) {
    as(t)
    const start = new Date(Date.UTC(2048, 0, 1 + ++daySeq, 5, 0, 0))
    const r = await createBooking({
      branchId: t.branchId,
      customerName: 'QA',
      customerPhone: `98700${String(30000 + phoneSeq++).padStart(5, '0')}`,
      source: 'staff',
      advanceTenders: advance as never,
      slots: [{ resourceId: t.resourceId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 3600_000).toISOString() }],
    })
    if (!r.bookingId) throw new Error(`createBooking failed: ${r.error}`)
    if (checkIn) {
      const c = await setBookingStatus(r.bookingId, 'checked_in')
      if (c.error) throw new Error(c.error)
    }
    return r.bookingId
  }
  const bill = (t: T, bookingId: string, promoCode?: string) =>
    withUser(t.userId, (tx) => issueInvoiceForBooking(tx, { id: t.tenantId, timezone: TZ }, { bookingId, promoCode }))
  const cap = async (invoiceId: string) =>
    (await owner.query<{ id: string; amount: string; method: string }>(
      `select id, amount, method from payments where invoice_id=$1 and status='captured' order by created_at`, [invoiceId])).rows
  const refundAll = async (t: T, invoiceId: string) => {
    as(t)
    for (const p of await cap(invoiceId)) {
      const r = await refundPayment({ paymentId: p.id, amount: Number(p.amount), reason: 'refund' })
      if (r.error) throw new Error(r.error)
    }
  }
  const payRest = async (t: T, bookingId: string, invoiceId: string) => {
    const due = (await owner.query<{ due: string }>(
      `select (i.total - coalesce((select sum(amount) from payments where invoice_id=i.id and status='captured'),0))::text due from invoices i where i.id=$1`,
      [invoiceId])).rows[0].due
    if (Number(due) > 0) {
      await owner.query(
        `insert into payments (tenant_id,branch_id,invoice_id,method,amount,status) values ($1,$2,$3,'cash',$4,'captured')`,
        [t.tenantId, t.branchId, invoiceId, due])
    }
    await withUser(t.userId, (tx) => completeBookingIfFullySettled(tx, t.tenantId, bookingId))
  }
  const row = async (id: string) =>
    (await owner.query<{ status: string; review: boolean }>(`select status, deposit_review_required review from bookings where id=$1`, [id])).rows[0]
  const addIntent = (t: T, bookingId: string, amount: string, n: string) =>
    owner.query(
      `insert into payment_intents (tenant_id,branch_id,booking_id,purpose,gateway_order_id,gateway_payment_id,amount,status)
       values ($1,$2,$3,'booking_deposit',$4,$5,$6,'paid')`,
      [t.tenantId, t.branchId, bookingId, `order_LE${tag}${n}`, `pay_LE${tag}${n}`, amount])

  const S = await makeTenant('recording_studio')
  const G = await makeTenant('gaming_cafe')

  console.log('\n── promo use returns on void ──')
  {
    const promo = (await owner.query<{ id: string }>(
      `insert into promo_codes (tenant_id,code,discount_type,discount_value,valid_from,valid_until,max_uses)
       values ($1,$2,'percentage',10, now() - interval '1 day', now() + interval '30 days', 5) returning id`,
      [S.tenantId, `LE${tag}`])).rows[0].id
    const uses = async () => Number((await owner.query<{ uses: number }>(`select uses from promo_codes where id=$1`, [promo])).rows[0].uses)
    const id = await mkBooking(S, true)
    const inv = await bill(S, id, `LE${tag}`)
    check('billing with the promo counts one use', (await uses()) === 1, await uses())
    as(S)
    const vd = await voidInvoice({ invoiceId: inv.invoiceId, reason: 'x' })
    check('void succeeds', !vd.error, vd)
    check('the use goes back (0)', (await uses()) === 0, await uses())
    const inv2 = await bill(S, id, `LE${tag}`)
    check('re-bill takes the promo again (1 use, not 2)', inv2.invoiceId !== inv.invoiceId && (await uses()) === 1, await uses())
  }

  console.log('\n── advance: refunded tender not re-applied, unreached tender applied once ──')
  {
    const id = await mkBooking(G, true, [{ method: 'cash', amount: 10000 }, { method: 'upi', amount: 300 }])
    const inv1 = await bill(G, id)
    const p1 = await cap(inv1.invoiceId)
    check('invoice #1 took only the first tender', p1.length === 1 && p1[0].method === 'cash', p1)
    await payRest(G, id, inv1.invoiceId)
    await refundAll(G, inv1.invoiceId)
    as(G)
    const vd = await voidInvoice({ invoiceId: inv1.invoiceId, reason: 'x' })
    check('void succeeds', !vd.error, vd)
    check('booking reopened', (await row(id)).status === 'checked_in', await row(id))
    const inv2 = await bill(G, id)
    const p2 = await cap(inv2.invoiceId)
    check('re-bill applies the never-reached UPI tender exactly once, and NOT the refunded cash one',
      p2.length === 1 && p2[0].method === 'upi' && Number(p2[0].amount) === 300, p2)
    const stamped = (await owner.query(`select invoice_id from advance_payments where booking_id=$1`, [id])).rows
    check('every tender reckoned with exactly once', stamped.every((r) => r.invoice_id !== null) && new Set(stamped.map((r) => r.invoice_id)).size === 2, stamped)
  }

  console.log('\n── deposit: refunded deposit not re-applied, new/unrefunded one applied once ──')
  {
    const id = await mkBooking(S, true)
    await addIntent(S, id, '200.00', 'a')
    const inv1 = await bill(S, id)
    const p1 = await cap(inv1.invoiceId)
    check('invoice #1 carried the 200 deposit', p1.length === 1 && Number(p1[0].amount) === 200, p1)
    await payRest(S, id, inv1.invoiceId)
    await owner.query(`update bookings set deposit_review_required=true where id=$1`, [id])
    await refundAll(S, inv1.invoiceId)
    check('flag clears once the refunds are done — the deposit is accounted for on the invoice', (await row(id)).review === false, await row(id))
    as(S)
    const vd = await voidInvoice({ invoiceId: inv1.invoiceId, reason: 'x' })
    check('void succeeds', !vd.error, vd)
    await addIntent(S, id, '150.00', 'b') // a second deposit, never on any bill
    const inv2 = await bill(S, id)
    const p2 = await cap(inv2.invoiceId)
    check('re-bill applies only the second deposit (150), not the refunded 200', p2.length === 1 && Number(p2[0].amount) === 150, p2)
    const again = await owner.query(`select count(*)::int n from payments where gateway_payment_id=$1`, [`pay_LE${tag}b`])
    check('and it is on exactly one payments row', again.rows[0].n === 1, again.rows)
  }

  console.log('\n── review flag stays while a different deposit is still owed ──')
  {
    const id = await mkBooking(S, true)
    const inv = await bill(S, id)
    await payRest(S, id, inv.invoiceId)
    await addIntent(S, id, '120.00', 'c') // paid online, never reached an invoice
    await owner.query(`update bookings set deposit_review_required=true where id=$1`, [id])
    await refundAll(S, inv.invoiceId)
    check('flag NOT cleared by refunding the invoice — the 120 deposit is still held', (await row(id)).review === true, await row(id))
    as(S)
    await voidInvoice({ invoiceId: inv.invoiceId, reason: 'x' })
    check('nor by the void', (await row(id)).review === true, await row(id))
  }

  await owner.end()
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
