/**
 * M44 #2 — a completed non-restaurant booking can be re-billed after its invoice is voided.
 *
 * After full payment a non-restaurant booking auto-completes
 * (completeBookingIfFullySettled). Voiding its last live invoice used to leave
 * it 'completed', which billing refuses — stranded. Now the void reopens it to
 * checked_in (or confirmed if it was never checked in), audited, without ever
 * touching the slot's `active` flag.
 *
 *   pay in full -> auto-complete -> refund -> void -> reopened -> re-bill
 *   never-checked-in -> reopens to confirmed
 *   restaurant -> untouched
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-void-rebill-completed.ts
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

  async function makeTenant(industry: 'recording_studio' | 'restaurant') {
    const slug = `voidrebill-${industry.replace(/_/g, '')}-${tag}`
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
  async function mkBooking(t: T, checkIn: boolean) {
    as(t)
    const start = new Date(Date.UTC(2048, 0, 1 + ++daySeq, 5, 0, 0))
    const r = await createBooking({
      branchId: t.branchId,
      customerName: 'QA',
      customerPhone: `98700${String(20000 + phoneSeq++).padStart(5, '0')}`,
      source: 'staff',
      advanceTenders: [],
      slots: [{ resourceId: t.resourceId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 3600_000).toISOString() }],
    })
    if (!r.bookingId) throw new Error(`createBooking failed: ${r.error}`)
    if (checkIn) {
      const c = await setBookingStatus(r.bookingId, 'checked_in')
      if (c.error) throw new Error(c.error)
    }
    return r.bookingId
  }
  const bill = (t: T, bookingId: string) =>
    withUser(t.userId, (tx) => issueInvoiceForBooking(tx, { id: t.tenantId, timezone: TZ }, { bookingId }))
  const payFull = async (t: T, bookingId: string, invoiceId: string) => {
    const pay = (await owner.query<{ id: string }>(
      `insert into payments (tenant_id,branch_id,invoice_id,method,amount,status)
       values ($1,$2,$3,'cash','1000.00','captured') returning id`, [t.tenantId, t.branchId, invoiceId])).rows[0].id
    const done = await withUser(t.userId, (tx) => completeBookingIfFullySettled(tx, t.tenantId, bookingId))
    return { pay, done }
  }
  const row = async (id: string) =>
    (await owner.query<{ status: string; completed_at: Date | null; active: boolean }>(
      `select b.status, b.completed_at, (select bool_and(active) from booking_slots where booking_id=b.id) active from bookings b where b.id=$1`, [id])).rows[0]

  const S = await makeTenant('recording_studio')
  const R = await makeTenant('restaurant')

  // ── full lifecycle ──────────────────────────────────────────────────────
  console.log('\n── pay in full, refund, void, re-bill ──')
  {
    const id = await mkBooking(S, true)
    const inv1 = await bill(S, id)
    const { pay, done } = await payFull(S, id, inv1.invoiceId)
    check('full payment auto-completes the booking', done && (await row(id)).status === 'completed')
    as(S)
    const rf = await refundPayment({ paymentId: pay, amount: 1000, reason: 'customer dispute' })
    check('refund succeeds', !rf.error, rf)
    const vd = await voidInvoice({ invoiceId: inv1.invoiceId, reason: 'billed wrong' })
    check('void succeeds', !vd.error, vd)
    const b = await row(id)
    check('booking is back to checked_in with completed_at cleared', b.status === 'checked_in' && b.completed_at === null, b)
    check('slot stays active throughout', b.active === true, b)
    const a = (await owner.query(`select before, after from audit_log where entity_id=$1 and action='booking.reopened_after_void'`, [id])).rows
    check('reopen is audited', a.length === 1 && a[0].before.status === 'completed' && a[0].after.status === 'checked_in', a)
    const inv2 = await bill(S, id).catch((e) => ({ error: String(e) }))
    check('the booking can be re-billed', 'invoiceId' in inv2 && inv2.invoiceId !== inv1.invoiceId, inv2)
  }

  console.log('\n── never checked in → reopens to confirmed ──')
  {
    const id = await mkBooking(S, false)
    const inv = await bill(S, id)
    const { pay } = await payFull(S, id, inv.invoiceId)
    await owner.query(`update bookings set status='completed', completed_at=now() where id=$1`, [id])
    as(S)
    await refundPayment({ paymentId: pay, amount: 1000, reason: 'x' })
    const vd = await voidInvoice({ invoiceId: inv.invoiceId, reason: 'x' })
    check('void succeeds', !vd.error, vd)
    check('reopens to confirmed', (await row(id)).status === 'confirmed')
  }

  console.log('\n── restaurant: unchanged ──')
  {
    const id = await mkBooking(R, true)
    const inv = await bill(R, id)
    const pay = (await owner.query<{ id: string }>(
      `insert into payments (tenant_id,branch_id,invoice_id,method,amount,status) values ($1,$2,$3,'cash','1000.00','captured') returning id`,
      [R.tenantId, R.branchId, inv.invoiceId])).rows[0].id
    await owner.query(`update bookings set status='completed', completed_at=now() where id=$1`, [id])
    as(R)
    await refundPayment({ paymentId: pay, amount: 1000, reason: 'x' })
    await voidInvoice({ invoiceId: inv.invoiceId, reason: 'x' })
    check('restaurant booking stays completed', (await row(id)).status === 'completed')
  }

  await owner.end()
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
