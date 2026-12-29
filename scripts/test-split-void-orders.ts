/**
 * M44 #4 — voiding ONE check of a split bill must not reopen orders other live
 * checks still cover, in every split mode (even / seat / item); and the generic
 * order-line edit/remove refuses takeaway and delivery orders.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs scripts/test-split-void-orders.ts
 */
import { Pool } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { seatTableSessionCore, assertBookingFullyPaid, BookingError } from '../lib/booking/service'
import { createOrderCore } from '../lib/orders/service'
import { issueInvoiceForBooking, BillingError } from '../lib/billing/invoice'
import { issueSplitBillForBooking, type SplitInput } from '../lib/billing/split'
import { PaymentError } from '../lib/billing/payments'
import { voidInvoiceRecord } from '../lib/billing/refunds'
import { editOrderItemQuantityCore, removeOrderItemCore } from '../lib/orders/service'
import { loadEnv } from './env'

type Db = NodePgDatabase<typeof schema>

let pass = 0,
  fail = 0
const check = (l: string, c: boolean) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}`)
  if (c) pass++
  else fail++
}
const paise = (n: number | string) => Math.round(Number(n) * 100)

const TZ = 'Asia/Kolkata'

async function main() {
  loadEnv()

  const ownerPool = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const appPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8 })
  const app = drizzle(appPool, { schema })

  async function withUser<T>(userId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
    return app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`)
      return fn(tx as unknown as Db)
    })
  }

  type Tenant = {
    tenantId: string
    branchId: string
    userId: string
    membershipId: string
    itemId5: string // 5% GST item, 100.00
    itemId18: string // 18% GST item, 250.00
    tables: string[]
  }

  async function makeTenant(slug: string, tableCount = 3): Promise<Tenant> {
    const t = await ownerPool.query<{ id: string }>(
      `insert into tenants (slug,name,status,timezone,industry) values ($1,$2,'active',$3,'restaurant')
       on conflict (slug) do update set name=excluded.name returning id`,
      [slug, `${slug} co`, TZ],
    )
    const tenantId = t.rows[0].id
    const b = await ownerPool.query<{ id: string }>(
      `insert into branches (tenant_id,name,is_primary) values ($1,'Main',true)
       on conflict (tenant_id,name) do update set is_primary=true returning id`,
      [tenantId],
    )
    const branchId = b.rows[0].id
    const u = await ownerPool.query<{ id: string }>(
      `insert into users (email,password_hash) values ($1,'x')
       on conflict (email) do update set email=excluded.email returning id`,
      [`waiter@${slug}.test`],
    )
    const m = await ownerPool.query<{ id: string }>(
      `insert into memberships (tenant_id,user_id,role,status) values ($1,$2,'owner','active')
       on conflict (tenant_id,user_id) do update set role='owner', status='active' returning id`,
      [tenantId, u.rows[0].id],
    )
    const cat = await ownerPool.query<{ id: string }>(
      `insert into menu_categories (tenant_id,name) values ($1,'Mains')
       on conflict (tenant_id,name) do update set name=excluded.name returning id`,
      [tenantId],
    )
    const tax5 = await ownerPool.query<{ id: string }>(
      `insert into tax_rates (tenant_id,name,percent) values ($1,'GST 5','5.00') returning id`,
      [tenantId],
    )
    const tax18 = await ownerPool.query<{ id: string }>(
      `insert into tax_rates (tenant_id,name,percent) values ($1,'GST 18','18.00') returning id`,
      [tenantId],
    )
    const item5 = await ownerPool.query<{ id: string }>(
      `insert into menu_items (tenant_id,category_id,name,price,tax_rate_id) values ($1,$2,'Pasta','100.00',$3) returning id`,
      [tenantId, cat.rows[0].id, tax5.rows[0].id],
    )
    const item18 = await ownerPool.query<{ id: string }>(
      `insert into menu_items (tenant_id,category_id,name,price,tax_rate_id) values ($1,$2,'Wine','250.00',$3) returning id`,
      [tenantId, cat.rows[0].id, tax18.rows[0].id],
    )
    const rt = await ownerPool.query<{ id: string }>(
      `insert into resource_types (tenant_id,name,hourly_rate) values ($1,'Table','0')
       on conflict (tenant_id,name) do update set name=excluded.name returning id`,
      [tenantId],
    )
    const tableIds: string[] = []
    for (let i = 0; i < tableCount; i++) {
      const r = await ownerPool.query<{ id: string }>(
        `insert into resources (tenant_id,branch_id,resource_type_id,name) values ($1,$2,$3,$4) returning id`,
        [tenantId, branchId, rt.rows[0].id, `T${i + 1}`],
      )
      tableIds.push(r.rows[0].id)
    }
    return {
      tenantId,
      branchId,
      userId: u.rows[0].id,
      membershipId: m.rows[0].id,
      itemId5: item5.rows[0].id,
      itemId18: item18.rows[0].id,
      tables: tableIds,
    }
  }

  async function seat(t: Tenant, resourceId: string, coverCount: number) {
    return withUser(t.userId, (tx) =>
      seatTableSessionCore(tx, { tenantId: t.tenantId, timezone: TZ, membershipId: t.membershipId }, { branchId: t.branchId, resourceId, coverCount }),
    )
  }

  async function order(t: Tenant, bookingId: string, items: { menuItemId: string; qty: number; seatNo?: number }[]) {
    return withUser(t.userId, (tx) =>
      createOrderCore(tx, { tenantId: t.tenantId, timezone: TZ, membershipId: t.membershipId }, { branchId: t.branchId, bookingId, items }),
    )
  }

  async function whole(t: Tenant, bookingId: string) {
    return withUser(t.userId, (tx) => issueInvoiceForBooking(tx, { id: t.tenantId, timezone: TZ }, { bookingId }))
  }

  async function split(t: Tenant, bookingId: string, input: SplitInput) {
    return withUser(t.userId, (tx) =>
      issueSplitBillForBooking(tx, { id: t.tenantId, timezone: TZ }, { bookingId, ...input }),
    )
  }

  async function attempt<T>(fn: () => Promise<T>) {
    try {
      const value = await fn()
      return { ok: true as const, value }
    } catch (e) {
      return {
        ok: false as const,
        billing: e instanceof BillingError,
        booking: e instanceof BookingError,
        payment: e instanceof PaymentError,
        message: e instanceof Error ? e.message : String(e),
      }
    }
  }

  async function complete(t: Tenant, bookingId: string) {
    await withUser(t.userId, (tx) => assertBookingFullyPaid(tx, t.tenantId, bookingId))
    await withUser(t.userId, (tx) => tx.update(schema.bookings).set({ status: 'completed' }).where(sql`${schema.bookings.id} = ${bookingId}`))
  }

  async function cancel(t: Tenant, bookingId: string) {
    await withUser(t.userId, (tx) => tx.update(schema.bookings).set({ status: 'cancelled' }).where(sql`${schema.bookings.id} = ${bookingId}`))
  }

  async function invoiceRows(bookingId: string) {
    const { rows } = await ownerPool.query(
      `select id, invoice_number, bill_group_id, bill_group_seq, subtotal, discount, tax_total, total, status
       from invoices where booking_id=$1 and status != 'void' order by bill_group_seq`,
      [bookingId],
    )
    return rows as {
      id: string
      invoice_number: string
      bill_group_id: string | null
      bill_group_seq: number | null
      subtotal: string
      discount: string
      tax_total: string
      total: string
      status: string
    }[]
  }

  async function invoiceItemRows(invoiceId: string) {
    const { rows } = await ownerPool.query(
      `select source_id, description, kind, line_total, tax_rate from invoice_items where invoice_id=$1 order by created_at`,
      [invoiceId],
    )
    return rows as { source_id: string | null; description: string; kind: string; line_total: string; tax_rate: string }[]
  }

  async function orderItemIds(bookingId: string) {
    const { rows } = await ownerPool.query(
      `select oi.id from order_items oi join orders o on o.id = oi.order_id where o.booking_id=$1`,
      [bookingId],
    )
    return rows.map((r) => r.id as string)
  }

  // A previous run that died mid-way leaves its tenant behind; start clean.
  await ownerPool.query(`delete from tenants where slug = 'testsplitvoid-a'`)
  const A = await makeTenant('testsplitvoid-a')

  const actor = { tenantId: A.tenantId, membershipId: A.membershipId }
  const doVoid = (invoiceId: string) => withUser(A.userId, (tx) => voidInvoiceRecord(tx, actor, { invoiceId, reason: 'test' }))
  const orderStatus = async (orderId: string) => (await ownerPool.query('select status from orders where id=$1', [orderId])).rows[0].status as string
  const invStatus = async (id: string) => (await ownerPool.query('select status, total from invoices where id=$1', [id])).rows[0] as { status: string; total: string }
  const lineIds = async (orderId: string) => (await ownerPool.query('select id from order_items where order_id=$1 order by item_name', [orderId])).rows.map((r) => r.id as string)

  // ── item mode ─────────────────────────────────────────────────────────────
  console.log('\n── item split ──')
  {
    const session = await seat(A, A.tables[0], 4)
    const o1 = await order(A, session.id, [{ menuItemId: A.itemId5, qty: 1 }, { menuItemId: A.itemId18, qty: 1 }]) // spans both checks
    const o2 = await order(A, session.id, [{ menuItemId: A.itemId5, qty: 1 }]) // check 1 only
    const [o1a, o1b] = await lineIds(o1.id)
    const [o2a] = await lineIds(o2.id)
    const r = await split(A, session.id, { mode: 'item', checkCount: 2, assignments: { [o1a]: 0, [o1b]: 1, [o2a]: 0 } })
    const [c1, c2] = r.checks
    const before2 = await invStatus(c2.invoiceId)
    await doVoid(c1.invoiceId)
    check('item: order spread over both checks stays billed', (await orderStatus(o1.id)) === 'billed')
    check('item: order only on the voided check reopens', (await orderStatus(o2.id)) === 'open')
    const after2 = await invStatus(c2.invoiceId)
    check('item: the other check is untouched (live, same total)', after2.status === before2.status && after2.total === before2.total && after2.status !== 'void')
    await doVoid(c2.invoiceId)
    check('item: voiding the last check reopens the spread order', (await orderStatus(o1.id)) === 'open')
    await cancel(A, session.id)
  }

  // ── seat mode (with an un-tagged, shared order) ───────────────────────────
  console.log('\n── seat split ──')
  {
    const session = await seat(A, A.tables[1], 4)
    const oa = await order(A, session.id, [{ menuItemId: A.itemId18, qty: 1, seatNo: 1 }])
    const ob = await order(A, session.id, [{ menuItemId: A.itemId5, qty: 1, seatNo: 2 }])
    const oc = await order(A, session.id, [{ menuItemId: A.itemId5, qty: 1 }]) // shared across both checks
    const r = await split(A, session.id, { mode: 'seat' })
    const [c1, c2] = r.checks
    await doVoid(c1.invoiceId)
    check('seat: order tagged only to the voided seat reopens', (await orderStatus(oa.id)) === 'open')
    check('seat: other seat order stays billed', (await orderStatus(ob.id)) === 'billed')
    check('seat: shared (untagged) order stays billed while a check is live', (await orderStatus(oc.id)) === 'billed')
    check('seat: the other check is still live', (await invStatus(c2.invoiceId)).status !== 'void')
    await doVoid(c2.invoiceId)
    check('seat: last void reopens the rest, including the shared order', (await orderStatus(ob.id)) === 'open' && (await orderStatus(oc.id)) === 'open')
    await cancel(A, session.id)
  }

  // ── even mode ─────────────────────────────────────────────────────────────
  console.log('\n── even split ──')
  {
    const session = await seat(A, A.tables[2], 4)
    const o = await order(A, session.id, [{ menuItemId: A.itemId5, qty: 4 }])
    const r = await split(A, session.id, { mode: 'even', checkCount: 3 })
    await doVoid(r.checks[0].invoiceId)
    check('even: voiding one of three keeps the order billed', (await orderStatus(o.id)) === 'billed')
    await doVoid(r.checks[1].invoiceId)
    check('even: still billed with one check live', (await orderStatus(o.id)) === 'billed')
    check('even: the remaining check is live', (await invStatus(r.checks[2].invoiceId)).status !== 'void')
    await doVoid(r.checks[2].invoiceId)
    check('even: voiding the last check reopens the order', (await orderStatus(o.id)) === 'open')
    await cancel(A, session.id)
  }

  // ── generic edit/remove refuses takeaway + delivery ───────────────────────
  console.log('\n── takeaway / delivery order lines ──')
  for (const type of ['takeaway', 'delivery', 'dine_in'] as const) {
    const session = await seat(A, A.tables[0], 2)
    const o = await order(A, session.id, [{ menuItemId: A.itemId5, qty: 2 }])
    const [line] = await lineIds(o.id)
    if (type !== 'dine_in') {
      const upd = await attempt(() => ownerPool.query(`update orders set order_type=$1, delivery_address = case when $1 = 'delivery' then '1 Test Lane' end where id=$2`, [type, o.id]))
      if (!upd.ok) { check(`${type}: fixture could not be built (${upd.message})`, false); await cancel(A, session.id); continue }
    }
    const edit = await attempt(() => withUser(A.userId, (tx) => editOrderItemQuantityCore(tx, actor, { orderItemId: line, newQty: 1 })))
    const rem = await attempt(() => withUser(A.userId, (tx) => removeOrderItemCore(tx, actor, { orderItemId: line })))
    if (type === 'dine_in') {
      check('dine-in: edit still works (unchanged)', edit.ok)
      check('dine-in: remove still works (unchanged)', rem.ok)
    } else {
      check(`${type}: generic edit is refused`, !edit.ok && /cannot be edited here/i.test(edit.message))
      check(`${type}: generic remove is refused`, !rem.ok && /cannot be edited here/i.test(rem.message))
    }
    await cancel(A, session.id)
  }

  // ── cleanup ───────────────────────────────────────────────────────────────
  await ownerPool.query('delete from tenants where id = any($1)', [[A.tenantId]])
  await ownerPool.query(`delete from users where email like '%@testsplitvoid-%.test'`)
  await ownerPool.end()
  await appPool.end()

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
