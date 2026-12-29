/**
 * cancelReservation (lib/actions/reservations.ts) must apply the same rules as
 * cancelling any booking (setBookingStatus):
 *
 *   - a live (non-void) invoice blocks the cancel until it is refunded + voided
 *   - a paid online deposit raises deposit_review_required
 *   - a booking holding the customer's money (paid deposit or cash advance) can
 *     only be cancelled by a manager, not by a receptionist / cashier
 *   - an unpaid reservation still cancels for any reservation staff, as before
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-cancel-reservation-guards.ts
 */
import { createHash, randomBytes } from 'node:crypto'
import { Pool } from 'pg'
import { loadEnv } from './env'
import { entitleTenant } from './entitle-fixture'

loadEnv()
let pass = 0
let fail = 0
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${cond ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (cond) pass++
  else fail++
}

async function main() {
  const { cancelReservation } = await import('../lib/actions/reservations')
  const owner = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const q = <T extends object>(text: string, params: unknown[] = []) => owner.query<T>(text, params)
  const tag = randomBytes(3).toString('hex')
  const g = globalThis as { __ARENA_TEST_HEADERS?: Record<string, string>; __ARENA_TEST_SESSION?: string }

  const slug = `cancel-resv-${tag}`
  const tenantId = (
    await q<{ id: string }>(
      `insert into tenants (slug,name,status,timezone,industry) values ($1,$2,'active','Asia/Kolkata','restaurant') returning id`,
      [slug, `${slug} co`],
    )
  ).rows[0].id
  await entitleTenant(owner, tenantId)
  const branchId = (
    await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary,status) values ($1,'Main',true,'active') returning id`, [tenantId])
  ).rows[0].id
  const tokens: Record<string, string> = {}
  for (const role of ['owner', 'manager', 'cashier', 'receptionist']) {
    const uid = (await q<{ id: string }>(`insert into users (email,password_hash,full_name) values ($1,'x',$2) returning id`, [`${role}-${tag}@example.test`, role])).rows[0].id
    await q(
      `insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,$3,$4::member_role,'active',$5)`,
      [tenantId, uid, branchId, role, role],
    )
    const token = randomBytes(32).toString('hex')
    await q(`insert into sessions (id,user_id,expires_at) values ($1,$2,now()+interval '1 day')`, [createHash('sha256').update(token).digest('hex'), uid])
    tokens[role] = token
  }
  const as = (role: string) => {
    g.__ARENA_TEST_HEADERS = { 'x-tenant-slug': slug }
    g.__ARENA_TEST_SESSION = tokens[role]
  }

  let seq = 0
  // An upcoming, unseated reservation: reserved_for set, resource_id null.
  async function mkReservation() {
    seq++
    return (
      await q<{ id: string }>(
        `insert into bookings (tenant_id,branch_id,booking_number,customer_name,status,source,subtotal,total,reserved_for,cover_count)
         values ($1,$2,$3,'QA','confirmed','staff','0','0', now() + interval '2 days', 2) returning id`,
        [tenantId, branchId, `RS-${tag}-${seq}`],
      )
    ).rows[0].id
  }
  const row = async (id: string) =>
    (
      await q<{ status: string; review: boolean; reason: string | null }>(
        `select status, deposit_review_required review, cancellation_reason reason from bookings where id=$1`,
        [id],
      )
    ).rows[0]
  const addPaidDeposit = (bookingId: string) =>
    q(
      `insert into payment_intents (tenant_id,branch_id,booking_id,purpose,gateway_order_id,gateway_payment_id,amount,status)
       values ($1,$2,$3,'booking_deposit',$4,$5,'200.00','paid')`,
      [tenantId, branchId, bookingId, `order_CR${tag}${++seq}`, `pay_CR${tag}${seq}`],
    )

  console.log('── an unpaid reservation: unchanged ──')
  {
    const id = await mkReservation()
    as('receptionist')
    const r = await cancelReservation({ bookingId: id, reason: 'Guest cancelled' })
    const b = await row(id)
    check('a receptionist cancels an unpaid reservation', !r.error && b.status === 'cancelled' && b.reason === 'Guest cancelled', { r, b })
    check('...and no refund flag is raised', b.review === false, b)
  }

  console.log('\n── a live invoice blocks the cancel ──')
  {
    const id = await mkReservation()
    const inv = (
      await q<{ id: string }>(
        `insert into invoices (tenant_id,branch_id,booking_id,invoice_number,status,subtotal,tax_total,total)
         values ($1,$2,$3,$4,'issued','300','0','300') returning id`,
        [tenantId, branchId, id, `CR-${tag}-1`],
      )
    ).rows[0].id
    for (const role of ['receptionist', 'manager', 'owner']) {
      as(role)
      const r = await cancelReservation({ bookingId: id, reason: 'x' })
      check(`${role}: refused while the invoice is live`, /bill|invoice/i.test(r.error ?? ''), r)
    }
    check('...and the reservation stays confirmed', (await row(id)).status === 'confirmed')
    await q(`update invoices set status='void' where id=$1`, [inv])
    as('manager')
    const after = await cancelReservation({ bookingId: id, reason: 'voided first' })
    check('once the invoice is void it can be cancelled', !after.error && (await row(id)).status === 'cancelled', after)
  }

  console.log('\n── a paid online deposit: manager-only, flagged ──')
  {
    const id = await mkReservation()
    await addPaidDeposit(id)
    for (const role of ['receptionist', 'cashier']) {
      as(role)
      const r = await cancelReservation({ bookingId: id, reason: 'x' })
      check(`${role}: refused`, /manager/i.test(r.error ?? ''), r)
    }
    const still = await row(id)
    check('...and nothing changed', still.status === 'confirmed' && still.review === false, still)
    as('manager')
    const r = await cancelReservation({ bookingId: id, reason: 'Guest cancelled' })
    const b = await row(id)
    check('a manager cancels it', !r.error && b.status === 'cancelled', { r, b })
    check('...and the refund-review flag is raised', b.review === true, b)
    const a = (await q<{ after: { deposit_review_required?: boolean } }>(`select after from audit_log where entity_id=$1 and action='reservation.cancelled'`, [id])).rows
    check('...and the audit row records it', a.length === 1 && a[0].after.deposit_review_required === true, a)
  }

  console.log('\n── a cash advance: manager-only ──')
  {
    const id = await mkReservation()
    await q(`insert into advance_payments (tenant_id,branch_id,booking_id,method,amount) values ($1,$2,$3,'cash','100.00')`, [tenantId, branchId, id])
    as('receptionist')
    const refused = await cancelReservation({ bookingId: id, reason: 'x' })
    check('a receptionist is refused', /manager/i.test(refused.error ?? ''), refused)
    check('...and it stays confirmed', (await row(id)).status === 'confirmed')
    as('owner')
    const ok = await cancelReservation({ bookingId: id, reason: 'x' })
    check('the owner can cancel it', !ok.error && (await row(id)).status === 'cancelled', ok)
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  await owner.end()
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
