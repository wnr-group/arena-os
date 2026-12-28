/**
 * Session-charge override (M45 #1) — integration tests against a real database.
 *
 * Drives issueInvoiceForBooking on an RLS-scoped transaction through
 * `arena_app`, the same as scripts/test-billing-flow.ts:
 *   - a 200/h, 2h booking overridden to 300 or 150 bills exactly that before tax
 *   - slots at different GST rates reconcile to the paise
 *   - membership % and promo ignore the session part, still apply to food
 *   - typed discount / comp still apply to the whole bill, capped at what is owed
 *   - bad input and bad booking state are refused server-side
 *   - the booking's slots and rates are untouched; an audit row is written
 *
 *   npx tsx scripts/test-session-override.ts
 */
import { Pool } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { BillingError, issueInvoiceForBooking, type IssueInvoiceInput } from '../lib/billing/invoice'
import { createHash, randomBytes } from 'node:crypto'
import {
  allocateLargestRemainder,
  isDiscountableWhenSessionOverridden,
  paise,
  sessionPriceNeedsConfirmation,
  describeSessionDifference,
  priceBill,
  type BillLine,
  type PricingResult,
} from '../lib/billing/pricing'
import { canBillBooking } from '../lib/auth/roles'
import { loadEnv } from './env'

type Db = NodePgDatabase<typeof schema>

let pass = 0,
  fail = 0
const check = (l: string, c: boolean) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}`)
  if (c) pass++
  else fail++
}

const TZ = 'Asia/Kolkata'

async function main() {
  loadEnv()

  const ownerPool = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const appPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
  const app = drizzle(appPool, { schema })

  async function withUser<T>(userId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
    return app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`)
      return fn(tx as unknown as Db)
    })
  }

  // ── fixtures ──────────────────────────────────────────────────────────────
  const slug = 'testsessovr'
  const t = await ownerPool.query<{ id: string }>(
    `insert into tenants (slug,name,status,timezone) values ($1,$2,'active',$3)
     on conflict (slug) do update set name=excluded.name returning id`,
    [slug, `${slug} co`, TZ],
  )
  const tenantId = t.rows[0].id
  // A clean slate so the run is repeatable after a killed one.
  await ownerPool.query('delete from audit_log where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from invoices where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from order_items where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from orders where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from bookings where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from sequences where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from customer_memberships where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from membership_plans where tenant_id=$1', [tenantId])
  await ownerPool.query('delete from promo_codes where tenant_id=$1', [tenantId])

  const branch = await ownerPool.query<{ id: string }>(
    `insert into branches (tenant_id,name,is_primary) values ($1,'Main',true)
     on conflict (tenant_id,name) do update set is_primary=true returning id`,
    [tenantId],
  )
  const branchId = branch.rows[0].id
  const user = await ownerPool.query<{ id: string }>(
    `insert into users (email,password_hash) values ($1,'x')
     on conflict (email) do update set email=excluded.email returning id`,
    [`owner@${slug}.test`],
  )
  const userId = user.rows[0].id
  const mem = await ownerPool.query<{ id: string }>(
    `insert into memberships (tenant_id,user_id,role,status) values ($1,$2,'owner','active')
     on conflict (tenant_id,user_id) do update set role='owner', status='active' returning id`,
    [tenantId, userId],
  )
  const membershipId = mem.rows[0].id
  const rt = await ownerPool.query<{ id: string }>(
    `insert into resource_types (tenant_id,name,hourly_rate) values ($1,'PS5','200.00')
     on conflict (tenant_id,name) do update set hourly_rate='200.00' returning id`,
    [tenantId],
  )
  const res = await ownerPool.query<{ id: string }>(
    `insert into resources (tenant_id,branch_id,resource_type_id,name) values ($1,$2,$3,'Station 1')
     on conflict (tenant_id,name) do update set branch_id=excluded.branch_id returning id`,
    [tenantId, branchId, rt.rows[0].id],
  )
  const resourceId = res.rows[0].id

  let seq = 0
  type SlotSpec = { hours: number; rate: string; tax?: string }
  /** A confirmed booking; each slot is on its own day so the exclusion constraint never fires. */
  async function makeBooking(slots: SlotSpec[], opts: { customerId?: string | null; status?: string } = {}) {
    const n = ++seq
    const bk = await ownerPool.query<{ id: string }>(
      `insert into bookings (tenant_id,branch_id,booking_number,customer_id,status,subtotal,total)
       values ($1,$2,$3,$4,$5,'0','0') returning id`,
      [tenantId, branchId, `SO-${n}`, opts.customerId ?? null, opts.status ?? 'confirmed'],
    )
    const bookingId = bk.rows[0].id
    for (const [i, s] of slots.entries()) {
      const start = new Date(Date.UTC(2031, 0, 1 + n * 10 + i, 4, 0, 0))
      const end = new Date(start.getTime() + s.hours * 3600_000)
      await ownerPool.query(
        `insert into booking_slots
           (tenant_id,booking_id,resource_id,starts_at,ends_at,rate_applied,slot_total,
            resource_name,resource_type_name,tax_rate_percent,active)
         values ($1,$2,$3,$4,$5,$6,$7,'Station 1','PS5',$8,true)`,
        [tenantId, bookingId, resourceId, start, end, s.rate, (Number(s.rate) * s.hours).toFixed(2), s.tax ?? '0.00'],
      )
    }
    return bookingId
  }

  let orderSeq = 0
  async function addFood(bookingId: string, unitPrice: string, qty = 1, taxRate = '0.00') {
    const ord = await ownerPool.query<{ id: string }>(
      `insert into orders (tenant_id,branch_id,booking_id,order_number,status,channel,acceptance_status)
       values ($1,$2,$3,$4,'open','staff','accepted') returning id`,
      [tenantId, branchId, bookingId, `SOF-${++orderSeq}`],
    )
    await ownerPool.query(
      `insert into order_items (tenant_id,order_id,item_name,unit_price,tax_rate,qty,line_total)
       values ($1,$2,'Fries',$3,$4,$5,$6)`,
      [tenantId, ord.rows[0].id, unitPrice, taxRate, qty, (Number(unitPrice) * qty).toFixed(2)],
    )
  }

  async function bill(bookingId: string, extra: Partial<IssueInvoiceInput> = {}) {
    try {
      const r = await withUser(userId, (tx) =>
        issueInvoiceForBooking(tx, { id: tenantId, timezone: TZ }, { bookingId, ...extra }),
      )
      return { ok: true as const, ...r }
    } catch (e) {
      return { ok: false as const, billing: e instanceof BillingError, message: e instanceof Error ? e.message : String(e) }
    }
  }
  /** An override request as the action would hand it to the core. */
  const ovr = (amount: number, reason = 'Customer agreed a flat rate'): Partial<IssueInvoiceInput> => ({
    sessionChargeOverride: amount,
    overrideReason: reason,
    overrideByMembershipId: membershipId,
  })

  const invoiceRow = async (invoiceId: string) =>
    (await ownerPool.query('select * from invoices where id=$1', [invoiceId])).rows[0]
  const itemRows = async (invoiceId: string) =>
    (await ownerPool.query('select * from invoice_items where invoice_id=$1 order by kind, tax_rate::numeric, line_total::numeric', [invoiceId])).rows
  const p = (v: unknown) => paise(Number(v))

  // ── 0. the allocator, on its own ──────────────────────────────────────────
  check('allocator: equal weights, odd paisa → [1,0,0]… sums exactly', allocateLargestRemainder(1, [1, 1, 1]).join() === '1,0,0')
  check('allocator: 10001 over 10000:20000 → [3334,6667]', allocateLargestRemainder(10001, [10000, 20000]).join() === '3334,6667')
  check('allocator: zero total → all zero', allocateLargestRemainder(0, [5, 7]).every((x) => x === 0))
  check('allocator: all-zero weights split evenly', allocateLargestRemainder(100, [0, 0, 0, 0]).join() === '25,25,25,25')
  // M45 #3: the typo guard and the plain-language difference.
  check('confirm: 3000 vs 300 asks', sessionPriceNeedsConfirmation(300, 3000))
  check('confirm: 100 vs 300 (under half) asks', sessionPriceNeedsConfirmation(300, 100))
  check('confirm: exactly double / exactly half do not ask', !sessionPriceNeedsConfirmation(300, 600) && !sessionPriceNeedsConfirmation(300, 150))
  check('confirm: free session against a priced one asks', sessionPriceNeedsConfirmation(300, 0))
  check('confirm: a modest change does not ask', !sessionPriceNeedsConfirmation(300, 400) && !sessionPriceNeedsConfirmation(300, 250))
  check('diff label: "+₹100 over the app price"', describeSessionDifference(300, 400, (n) => `₹${n}`) === '+₹100 over the app price')
  check('diff label: under / same', describeSessionDifference(300, 250, (n) => `₹${n}`) === '₹50 under the app price' && describeSessionDifference(300, 300, (n) => `₹${n}`) === 'Same as the app price')
  let allExact = true
  let seed = 12345
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let i = 0; i < 500; i++) {
    const n = 1 + Math.floor(rnd() * 6)
    const w = Array.from({ length: n }, () => Math.floor(rnd() * 500000))
    const total = Math.floor(rnd() * 5_000_000)
    const s = allocateLargestRemainder(total, w)
    const sumW = w.reduce((a, b) => a + b, 0)
    const withinOne = sumW === 0 || s.every((x, k) => Math.abs(x - (total * w[k]) / sumW) < 1)
    if (s.reduce((a, b) => a + b, 0) !== total || s.some((x) => x < 0) || !withinOne) allExact = false
  }
  check('allocator: 500 random cases sum exactly, never negative, each within 1 paisa of its share', allExact)
  check('canBillBooking: cashier yes, floor_staff no on a reserved booking', canBillBooking('cashier', 'online') && !canBillBooking('floor_staff', 'online'))

  // ── 1. the headline: 200/h × 2h ───────────────────────────────────────────
  const base = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rBase = await bill(base)
  check('no override: bills the computed ₹400', rBase.ok && rBase.pricing.subtotal === 400)

  const up = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rUp = await bill(up, ovr(300))
  check('override 300 (higher): bills exactly ₹300 before tax', rUp.ok && rUp.pricing.subtotal === 300 && rUp.pricing.total === 300)
  if (rUp.ok) {
    const inv = await invoiceRow(rUp.invoiceId)
    check('override 300: stored invoice subtotal/total are 300.00', inv.subtotal === '300.00' && inv.total === '300.00')
    const items = await itemRows(rUp.invoiceId)
    check('override 300: one booking line, qty 1 at 300.00', items.length === 1 && items[0].kind === 'booking' && items[0].qty === '1.00' && items[0].line_total === '300.00')
  }

  const down = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rDown = await bill(down, ovr(150))
  check('override 150 (lower): bills exactly ₹150 before tax', rDown.ok && rDown.pricing.subtotal === 150 && rDown.pricing.total === 150)

  const free = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rFree = await bill(free, ovr(0))
  check('override 0: a free session is allowed', rFree.ok && rFree.pricing.subtotal === 0 && rFree.pricing.total === 0)
  if (rFree.ok) check('override 0: the ₹0 invoice settles on issue (paid)', (await invoiceRow(rFree.invoiceId)).status === 'paid')

  // ── 2. slots at different GST rates reconcile to the paise ─────────────────
  const mixed = await makeBooking([
    { hours: 1, rate: '100.00', tax: '5.00' },
    { hours: 1, rate: '200.00', tax: '18.00' },
  ])
  const rMixed = await bill(mixed, ovr(100.01))
  check('mixed rates: override 100.01 bills exactly ₹100.01 before tax', rMixed.ok && p(rMixed.pricing.subtotal) === 10001)
  if (rMixed.ok) {
    const items = await itemRows(rMixed.invoiceId)
    check('mixed rates: shares are 33.34 @5% and 66.67 @18% (largest remainder)', items.length === 2 && items[0].line_total === '33.34' && items[1].line_total === '66.67')
    check('mixed rates: each line keeps its own GST rate', items[0].tax_rate === '5.00' && items[1].tax_rate === '18.00')
    const inv = await invoiceRow(rMixed.invoiceId)
    // 33.34×5% = 1.667→1.67 ; 66.67×18% = 12.0006→12.00
    check('mixed rates: tax computed on the new amount (1.67 + 12.00 = 13.67)', p(inv.tax_total) === 1367)
    check('mixed rates: total = lines + tax, to the paise', p(inv.total) === 10001 + 1367)
    const bk = (inv.tax_breakup as { cgst: string; sgst: string }[]).reduce((s, g) => s + p(g.cgst) + p(g.sgst), 0)
    check('mixed rates: CGST+SGST in the breakup add to the tax total', bk === p(inv.tax_total))
  }

  // ── 3. membership + promo ignore the session, still hit food ──────────────
  const cust = await ownerPool.query<{ id: string }>(
    `insert into customers (tenant_id,phone,name) values ($1,'+919876500001','Member')
     on conflict (tenant_id,phone) do update set name=excluded.name returning id`,
    [tenantId],
  )
  const customerId = cust.rows[0].id
  const plan = await ownerPool.query<{ id: string }>(
    `insert into membership_plans (tenant_id,name,price,duration_months,discount_percent,free_hours,wallet_credit)
     values ($1,'Gold','1000.00',12,'10.00','0','0') returning id`,
    [tenantId],
  )
  await ownerPool.query(
    `insert into customer_memberships (tenant_id,customer_id,plan_id,plan_name,price_paid,duration_months,discount_percent,expires_at,status)
     values ($1,$2,$3,'Gold','1000.00',12,'10.00',now() + interval '1 month','active')`,
    [tenantId, customerId, plan.rows[0].id],
  )
  await ownerPool.query(
    `insert into promo_codes (tenant_id,code,discount_type,discount_value,valid_from,valid_until,is_active)
     values ($1,'SOTEN','percentage','10.00',now() - interval '1 day',now() + interval '1 day',true)`,
    [tenantId],
  )

  // Without an override: 10% membership on ₹500 = 50, promo 10% of 450 = 45.
  const plain = await makeBooking([{ hours: 2, rate: '200.00' }], { customerId })
  await addFood(plain, '100.00')
  const rPlain = await bill(plain, { promoCode: 'SOTEN' })
  check('control (no override): membership 50 + promo 45 off ₹500', rPlain.ok && rPlain.pricing.discount === 95)

  // Override 300 + food 100: membership 10% of FOOD = 10, promo 10% of 90 = 9.
  const ov = await makeBooking([{ hours: 2, rate: '200.00' }], { customerId })
  await addFood(ov, '100.00')
  const rOv = await bill(ov, { ...ovr(300), promoCode: 'SOTEN' })
  check('override: subtotal is 300 session + 100 food = 400', rOv.ok && rOv.pricing.subtotal === 400)
  check('override: membership discounts the food only (₹10, not ₹40)', rOv.ok && rOv.membership?.discountAmount === 10)
  check('override: promo discounts the food only (10% of 90 = ₹9)', rOv.ok && rOv.pricing.discount === 19)
  check('override: total = 400 − 19 = ₹381', rOv.ok && rOv.pricing.total === 381)

  const ovLow = await makeBooking([{ hours: 2, rate: '200.00' }], { customerId })
  await addFood(ovLow, '100.00')
  const rOvLow = await bill(ovLow, ovr(0))
  check('override 0 + food: the member still gets 10% off the food (₹90 owed)', rOvLow.ok && rOvLow.pricing.total === 90)

  // ── 4. typed discount and comp still span the whole bill, capped ──────────
  const typed = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rTyped = await bill(typed, { ...ovr(300), discount: 50 })
  check('typed discount ₹50 comes off an overridden session (300 → 250)', rTyped.ok && rTyped.pricing.discount === 50 && rTyped.pricing.total === 250)

  const capped = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rCapped = await bill(capped, { ...ovr(300), discount: 9999 })
  check('typed discount is capped at what is owed (total 0, never negative)', rCapped.ok && rCapped.pricing.discount === 300 && rCapped.pricing.total === 0)

  const comped = await makeBooking([{ hours: 2, rate: '200.00' }])
  const rComp = await bill(comped, { ...ovr(300), comp: { amount: 1000, reason: 'Goodwill', membershipId } })
  check('comp is capped at the overridden amount', rComp.ok && rComp.pricing.discount === 300 && rComp.pricing.total === 0)

  // ── 5. validation, server-side ────────────────────────────────────────────
  const v = await makeBooking([{ hours: 1, rate: '200.00' }])
  const bad: [string, Partial<IssueInvoiceInput>, RegExp][] = [
    ['negative amount', ovr(-1), /zero or more/i],
    ['NaN amount', ovr(NaN), /zero or more/i],
    ['Infinity amount', ovr(Infinity), /zero or more/i],
    ['missing reason', { sessionChargeOverride: 100, overrideByMembershipId: membershipId }, /reason/i],
    ['2-char reason', ovr(100, 'ab'), /reason/i],
    ['whitespace-only reason', ovr(100, '     '), /reason/i],
    ['501-char reason', ovr(100, 'x'.repeat(501)), /reason/i],
    ['no actor recorded', { sessionChargeOverride: 100, overrideReason: 'fine reason' }, /recorded/i],
  ]
  for (const [label, extra, re] of bad) {
    const r = await bill(v, extra)
    check(`refused: ${label}`, !r.ok && r.billing && re.test(r.message))
  }
  check('3- and 500-character reasons are accepted', (await bill(await makeBooking([{ hours: 1, rate: '200.00' }]), ovr(100, 'abc'))).ok && (await bill(await makeBooking([{ hours: 1, rate: '200.00' }]), ovr(100, 'x'.repeat(500)))).ok)
  check('none of the refusals raised an invoice', (await ownerPool.query('select 1 from invoices where booking_id=$1', [v])).rowCount === 0)

  const dup = await bill(up, ovr(10))
  check('refused: bill already raised', !dup.ok && dup.billing && /already been billed/i.test(dup.message))
  check('…and the first bill is unchanged at ₹300', rUp.ok && Number((await invoiceRow(rUp.invoiceId)).total) === 300)

  const foodOnly = await makeBooking([])
  await addFood(foodOnly, '100.00')
  const rFoodOnly = await bill(foodOnly, ovr(50))
  check('refused: booking has no timed session', !rFoodOnly.ok && rFoodOnly.billing && /timed session/i.test(rFoodOnly.message))

  const cancelled = await makeBooking([{ hours: 1, rate: '200.00' }], { status: 'cancelled' })
  check('refused: booking not billable', !(await bill(cancelled, ovr(50))).ok)

  // ── 6. what the override must NOT touch, and what it must leave behind ────
  const slots = (await ownerPool.query('select rate_applied, slot_total from booking_slots where booking_id=$1', [up])).rows
  check('the booking slot keeps its rate and total (200.00 / 400.00)', slots.length === 1 && slots[0].rate_applied === '200.00' && slots[0].slot_total === '400.00')

  if (rUp.ok) {
    const audit = (await ownerPool.query(`select * from audit_log where entity_id=$1 and action='invoice.session_override'`, [rUp.invoiceId])).rows
    check('one audit row records who/what/why', audit.length === 1 && audit[0].actor_membership_id === membershipId)
    check('audit holds computed 400.00 → applied 300.00 and the reason', audit[0]?.before?.computed_session_charge === '400.00' && audit[0]?.after?.billed_session_charge === '300.00' && audit[0]?.after?.computed_session_charge === '400.00' && audit[0]?.after?.difference === '-100.00' && audit[0]?.after?.reason === 'Customer agreed a flat rate')
  }
  if (rUp.ok) {
    const row = (await invoiceRow(rUp.invoiceId)) as Record<string, unknown>
    check('M45 #2: invoice persists computed 400.00, billed 300.00, reason and actor',
      row.computed_session_charge === '400.00' && row.billed_session_charge === '300.00' &&
      row.session_override_reason === 'Customer agreed a flat rate' && row.session_override_by_membership_id === membershipId)
  }
  if (rBase.ok) {
    const row = (await invoiceRow(rBase.invoiceId)) as Record<string, unknown>
    check('M45 #2: a bill with no override leaves all four columns null',
      row.computed_session_charge === null && row.billed_session_charge === null &&
      row.session_override_reason === null && row.session_override_by_membership_id === null)
  }
  check('a bill with no override writes no override audit row', rBase.ok && (await ownerPool.query(`select 1 from audit_log where entity_id=$1 and action='invoice.session_override'`, [rBase.invoiceId])).rowCount === 0)

  // ── 7. discounts never reach the overridden session, even through GST groups ─
  // Pure: priceBill with a scoped discount.
  {
    const mk = (kind: BillLine['kind'], price: number, tax: number): BillLine => ({ description: kind, kind, qty: 1, unitPrice: price, taxPercent: tax })
    const lines = [mk('booking', 300, 18), mk('food', 100, 5)]
    const scoped = priceBill({ lines, scopedDiscount: { amount: 10, appliesTo: isDiscountableWhenSessionOverridden } })
    const pooled = priceBill({ lines, discount: 10 })
    check('scoped discount: ₹10 off the food leaves the 18% session group untouched (tax 54.00)', scoped.taxBreakup.find((g) => g.percent === 18)!.cgst * 2 === 54)
    check('scoped discount: the food group alone carries it (5% on 90 = 4.50)', paise(scoped.taxTotal) === 5400 + 450)
    check('control: the same ₹10 spread pro-rata WOULD have cut the session tax', paise(pooled.taxTotal) < paise(scoped.taxTotal))
    check('scoped discount: discount, taxable value and total reconcile', scoped.discount === 10 && scoped.taxableValue === 390 && paise(scoped.total) === 39000 + 5850)

    const capped = priceBill({ lines, scopedDiscount: { amount: 999, appliesTo: isDiscountableWhenSessionOverridden } })
    check('scoped discount is capped at the eligible lines (never touches the ₹300 session)', capped.discount === 100 && capped.taxableValue === 300)

    const both = priceBill({ lines, discount: 50, scopedDiscount: { amount: 100, appliesTo: isDiscountableWhenSessionOverridden } })
    check('scoped + general: food fully discounted, the general ₹50 lands on the session only', both.discount === 150 && both.taxableValue === 250 && paise(both.taxTotal) === 4500)

    let ok = true
    let sd = 99
    const r2 = () => (sd = (sd * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let i = 0; i < 400 && ok; i++) {
      const taxes = [0, 5, 12, 18, 28]
      const ls: BillLine[] = Array.from({ length: 2 + Math.floor(r2() * 5) }, (_, k) =>
        mk(k % 3 === 0 ? 'booking' : k % 3 === 1 ? 'food' : 'addon', Math.round(r2() * 90000) / 100, taxes[Math.floor(r2() * 5)]))
      const elig = ls.filter(isDiscountableWhenSessionOverridden).reduce((a, l) => a + l.unitPrice, 0)
      const scopedAmt = Math.round(r2() * elig * 100) / 100
      const gen = Math.round(r2() * 500 * 100) / 100
      const pr = priceBill({ lines: ls, discount: gen, scopedDiscount: { amount: scopedAmt, appliesTo: isDiscountableWhenSessionOverridden } })
      // taxable value never negative, and total discount is exactly scoped + capped general
      const wantScoped = Math.min(scopedAmt, Math.round(elig * 100) / 100)
      const wantGen = Math.min(gen, pr.subtotal - wantScoped)
      if (pr.taxableValue < 0 || paise(pr.discount) !== paise(wantScoped + wantGen) || paise(pr.taxableValue) !== paise(pr.subtotal) - paise(pr.discount)) ok = false
      // with a scoped discount only, the session lines' own tax is exactly what it would be undiscounted
      const only = priceBill({ lines: ls, scopedDiscount: { amount: scopedAmt, appliesTo: isDiscountableWhenSessionOverridden } })
      const sessionOnlyTax = priceBill({ lines: ls.filter((l) => l.kind === 'booking') }).taxTotal
      const sessionPlusRest = priceBill({ lines: ls.filter((l) => l.kind !== 'booking') })
      // the non-session lines absorb the whole scoped discount: compare against pricing them alone
      const restAlone = priceBill({ lines: sessionPlusRest.items, discount: wantScoped })
      if (Math.abs(paise(only.taxTotal) - paise(sessionOnlyTax) - paise(restAlone.taxTotal)) > 3) ok = false
    }
    check('400 random mixed-rate bills: discounts reconcile, never negative, session tax unmoved by a scoped discount', ok)

    const noScope = priceBill({ lines: [mk('booking', 100, 5), mk('food', 200, 18)], discount: 30 })
    // 5% group (100) takes 10, 18% group (200) takes 20 → 90 @5% = 4.50, 180 @18% = 32.40
    check('no scoped discount: the original pro-rata allocation is unchanged', noScope.discount === 30 && paise(noScope.taxTotal) === 3690)
  }

  // DB: a member + promo on a session override with mixed GST rates.
  {
    const ses = await makeBooking(
      [
        { hours: 1, rate: '100.00', tax: '5.00' },
        { hours: 1, rate: '200.00', tax: '18.00' },
      ],
      { customerId },
    )
    await addFood(ses, '100.00', 1, '12.00')
    const r = await bill(ses, { ...ovr(100.01), promoCode: 'SOTEN' })
    check('mixed rates + membership + promo: bill raised', r.ok)
    if (r.ok) {
      const inv = await invoiceRow(r.invoiceId)
      // session 33.34@5% + 66.67@18% = 100.01, untouched; food 100 − 10 (member) − 9 (promo) = 81 @12%
      check('session part taxed on its full overridden amount (1.67 + 12.00)', (inv.tax_breakup as { rate: string; cgst: string; sgst: string }[]).filter((g) => Number(g.rate) !== 12).reduce((s2, g) => s2 + p(g.cgst) + p(g.sgst), 0) === 1367)
      check('food taxed on the discounted 81.00 (9.72)', (inv.tax_breakup as { rate: string; cgst: string; sgst: string }[]).filter((g) => Number(g.rate) === 12).reduce((s2, g) => s2 + p(g.cgst) + p(g.sgst), 0) === 972)
      check('totals: discount 19.00, tax 23.39, total 204.40', p(inv.discount) === 1900 && p(inv.tax_total) === 2339 && p(inv.total) === 20440)
      const items = await itemRows(r.invoiceId)
      check('session lines still bill exactly 100.01 on the invoice', items.filter((i) => i.kind === 'booking').reduce((a, i) => a + p(i.line_total), 0) === 10001)
    }
  }

  // A happy-hour slot is overridden like any other — the override is the final word.
  {
    const hh = await makeBooking([{ hours: 2, rate: '200.00' }], { customerId })
    await ownerPool.query('update booking_slots set happy_hour_applied=true, slot_total=$2 where booking_id=$1', [hh, '350.00'])
    const r = await bill(hh, ovr(300))
    check('happy-hour slot: override bills exactly ₹300, not the blended ₹350, no member discount on it', r.ok && r.pricing.subtotal === 300 && r.pricing.discount === 0 && r.pricing.total === 300)
  }

  // ── 8. the POS preview and the final invoice agree ─────────────────────────
  const { getBillableForBooking, previewPromoForBooking } = await import('../lib/billing/data')
  const { loadIssuedPricing } = await import('../lib/billing/receipt')
  const ctx = {
    user: { id: userId, email: `owner@${slug}.test`, fullName: null, isPlatformAdmin: false },
    tenant: { id: tenantId, slug, name: `${slug} co`, industry: 'gaming_cafe', status: 'active', currency: 'INR', timezone: TZ },
    role: 'owner' as const,
    membershipId,
    branchId,
  }
  /** What BillScreen computes from the server's preview (same formula, same helpers). */
  const screenPricing = (d: NonNullable<Awaited<ReturnType<typeof getBillableForBooking>>>, promo = 0, typedDiscount = 0): PricingResult => {
    const gross = priceBill({ lines: d.lines })
    const mem = d.membership?.discountAmount ?? 0
    const afterMem = Math.max(0, gross.subtotal - mem)
    const promoOff = promo ? Math.min(promo, afterMem) : 0
    const typed = promo ? 0 : Math.min(typedDiscount, afterMem)
    return d.sessionOverride
      ? priceBill({ lines: d.lines, discount: typed, scopedDiscount: { amount: mem + promoOff, appliesTo: isDiscountableWhenSessionOverridden } })
      : priceBill({ lines: d.lines, discount: mem + promoOff + typed })
  }
  const same = (a: PricingResult, b: PricingResult) =>
    a.subtotal === b.subtotal && a.discount === b.discount && a.taxableValue === b.taxableValue && a.taxTotal === b.taxTotal && a.total === b.total &&
    JSON.stringify(a.taxBreakup) === JSON.stringify(b.taxBreakup) &&
    JSON.stringify(a.items.map((i) => [i.kind, i.lineTotal, i.taxPercent])) === JSON.stringify(b.items.map((i) => [i.kind, i.lineTotal, i.taxPercent]))

  for (const [label, amount] of [['higher (300)', 300], ['lower (150)', 150], ['free (0)', 0], ['odd paise (100.01)', 100.01]] as const) {
    const bk = await makeBooking(
      [
        { hours: 1, rate: '100.00', tax: '5.00' },
        { hours: 1, rate: '200.00', tax: '18.00' },
      ],
      { customerId },
    )
    await addFood(bk, '120.00', 2, '12.00')
    const preview = await getBillableForBooking(ctx, bk, { sessionChargeOverride: amount })
    const quote = await previewPromoForBooking(ctx, bk, 'SOTEN', { sessionChargeOverride: amount })
    const shown = preview ? screenPricing(preview, quote.ok ? quote.discount : 0) : null
    check(`preview ${label}: sessionOverride reports computed 300.00 → ${amount}`, !!preview?.sessionOverride && preview.sessionOverride.computed === 300 && preview.sessionOverride.applied === amount)
    check(`preview ${label}: promo quote prices food/add-ons only (member 24, promo 21.60)`, quote.ok && quote.discount === 21.6 && preview?.membership?.discountAmount === 24)
    const issued = await bill(bk, { ...ovr(amount), promoCode: 'SOTEN' })
    const frozen = issued.ok ? await withUser(userId, (tx) => loadIssuedPricing(tx, tenantId, issued.invoiceId)) : null
    check(`preview ${label}: screen total === written total === stored total`, !!shown && issued.ok && !!frozen && same(shown, issued.pricing) && same(issued.pricing, frozen))
    check(`preview ${label}: session lines on screen show exactly ${amount}`, !!shown && shown.items.filter((i) => i.kind === 'booking').reduce((a, i) => a + paise(i.lineTotal), 0) === paise(amount))
  }

  // typed discount (no promo) on the preview matches too — it is general, so it spans the session
  {
    const bk = await makeBooking([{ hours: 2, rate: '200.00', tax: '18.00' }], { customerId })
    await addFood(bk, '100.00', 1, '5.00')
    const preview = await getBillableForBooking(ctx, bk, { sessionChargeOverride: 300 })
    const shown = preview ? screenPricing(preview, 0, 50) : null
    const issued = await bill(bk, { ...ovr(300), discount: 50 })
    check('preview with a typed ₹50 discount === the invoice (typed discount is whole-bill)', !!shown && issued.ok && same(shown, issued.pricing))
  }

  // no override → preview is the plain computed one, byte for byte
  {
    const bk = await makeBooking([{ hours: 2, rate: '200.00' }])
    const plainView = await getBillableForBooking(ctx, bk)
    const noOverride = await getBillableForBooking(ctx, bk, {})
    check('no override: preview shows the computed ₹400 and reports no override', !!plainView && plainView.sessionOverride === null && plainView.sessionOverrideError === null && priceBill({ lines: plainView.lines }).subtotal === 400 && !!noOverride && same(priceBill({ lines: plainView.lines }), priceBill({ lines: noOverride.lines })))

    const bad = await getBillableForBooking(ctx, bk, { sessionChargeOverride: -5 })
    check('invalid override: preview falls back to the computed price with a reason', !!bad && bad.sessionOverride === null && !!bad.sessionOverrideError && priceBill({ lines: bad.lines }).subtotal === 400)

    const fo = await makeBooking([])
    await addFood(fo, '100.00')
    const noSession = await getBillableForBooking(ctx, fo, { sessionChargeOverride: 50 })
    check('food-only booking: preview refuses the override with a reason', !!noSession && noSession.sessionOverride === null && /timed session/i.test(noSession.sessionOverrideError ?? ''))

    const promoNo = await previewPromoForBooking(ctx, bk, 'SOTEN', { sessionChargeOverride: -1 })
    check('promo quote refuses an invalid override', !promoNo.ok)
  }

  // once billed, the preview shows the frozen bill and ignores any override
  {
    const after = await getBillableForBooking(ctx, up, { sessionChargeOverride: 10 })
    check('billed booking: override ignored, frozen ₹300 session shown', !!after && after.sessionOverride === null && after.existingInvoice !== null && after.lines.filter((l) => l.kind === 'booking').reduce((a, l) => a + l.qty * l.unitPrice, 0) === 300)
  }

  // ── 9. the real actions: blank means none, split carries it, role is gated ──
  const g = globalThis as { __ARENA_TEST_SESSION?: string; __ARENA_TEST_HEADERS?: Record<string, string> }
  async function signInAs(uid: string) {
    const token = randomBytes(32).toString('hex')
    await ownerPool.query(`insert into sessions (id, user_id, expires_at) values ($1,$2, now() + interval '1 day') on conflict (id) do nothing`, [createHash('sha256').update(token).digest('hex'), uid])
    g.__ARENA_TEST_SESSION = token
    g.__ARENA_TEST_HEADERS = { 'x-tenant-slug': slug }
  }
  const { createInvoiceForBooking, issueSplitBill, previewSplitBill } = await import('../lib/actions/billing')
  await signInAs(userId)

  {
    const blank = await makeBooking([{ hours: 2, rate: '200.00' }])
    const r = await createInvoiceForBooking({ bookingId: blank, sessionChargeOverride: '' as unknown as number })
    check('action: a blank override field bills the computed ₹400 (not a free session)', !r.error && !!r.invoiceId && Number((await invoiceRow(r.invoiceId!)).total) === 400)

    const viaAction = await makeBooking([{ hours: 2, rate: '200.00' }])
    const ok = await createInvoiceForBooking({ bookingId: viaAction, sessionChargeOverride: 150, overrideReason: 'Regular customer rate' })
    check('action: override 150 + reason bills ₹150', !ok.error && Number((await invoiceRow(ok.invoiceId!)).total) === 150)
    const aud = (await ownerPool.query(`select actor_membership_id from audit_log where entity_id=$1 and action='invoice.session_override'`, [ok.invoiceId])).rows
    check('action: the audit row names the signed-in membership', aud.length === 1 && aud[0].actor_membership_id === membershipId)

    const noReason = await createInvoiceForBooking({ bookingId: await makeBooking([{ hours: 2, rate: '200.00' }]), sessionChargeOverride: 150 })
    check('action: override without a reason is refused', /reason/i.test(noReason.error ?? ''))
    const neg = await createInvoiceForBooking({ bookingId: await makeBooking([{ hours: 2, rate: '200.00' }]), sessionChargeOverride: -1, overrideReason: 'negative' })
    check('action: a negative override is refused', !!neg.error && !neg.invoiceId)
  }

  // Split bill (restaurant-only): the override applies to the whole bill before splitting (M45 #3).
  const originalIndustry = (await ownerPool.query<{ industry: string }>('select industry::text as industry from tenants where id=$1', [tenantId])).rows[0].industry
  await ownerPool.query("update tenants set industry='restaurant' where id=$1", [tenantId])
  {
    const sp = await makeBooking([{ hours: 2, rate: '200.00' }])
    await addFood(sp, '100.00')
    // M45 #3: the override applies to the WHOLE bill before it is split.
    const whole = await makeBooking([{ hours: 2, rate: '200.00' }])
    await addFood(whole, '100.00')
    const single = await bill(whole, ovr(300))
    check('split: reference single bill with the override raised', single.ok)
    const singleRow = single.ok ? await invoiceRow(single.invoiceId) : null

    const noReason = await issueSplitBill({ bookingId: sp, mode: 'even', checkCount: 3, sessionChargeOverride: 300 })
    check('split: an override without a reason is refused and raises nothing', !!noReason.error && !noReason.billGroupId && (await ownerPool.query('select 1 from invoices where booking_id=$1', [sp])).rowCount === 0)

    const prev = await previewSplitBill({ bookingId: sp, mode: 'even', checkCount: 3, sessionChargeOverride: 300, overrideReason: 'Flat rate' })
    check('split: the preview prices the overridden session', !prev.error && prev.checks?.length === 3)
    const issued = await issueSplitBill({ bookingId: sp, mode: 'even', checkCount: 3, sessionChargeOverride: 300, overrideReason: 'Flat rate' })
    check('split: issued with an override', !issued.error && issued.checkCount === 3)
    const rows = (await ownerPool.query(`select subtotal::text, discount::text, tax_total::text, total::text, computed_session_charge::text c, billed_session_charge::text b from invoices where booking_id=$1 order by bill_group_seq`, [sp])).rows
    const sumOf = (k: string) => paise(rows.reduce((n: number, r: Record<string, string>) => n + Number(r[k]), 0))
    check('split: the checks add up to the whole single bill (subtotal, tax, total)',
      !!singleRow && sumOf('subtotal') === paise(Number(singleRow.subtotal)) && sumOf('tax_total') === paise(Number(singleRow.tax_total)) && sumOf('total') === paise(Number(singleRow.total)))
    check('split: preview totals equal the issued totals', !!prev.checks && prev.checks.every((c, i) => paise(c.total) === paise(Number(rows[i]?.total))))
    check('split: every check records computed 400 / billed 300', rows.every((r: Record<string, string>) => r.c === '400.00' && r.b === '300.00'))
    check('split: exactly one override audit row for the bill group',
      (await ownerPool.query(`select 1 from audit_log where action='invoice.session_override' and after->>'booking_id'=$1`, [sp])).rowCount === 1)

    const sp2 = await makeBooking([{ hours: 2, rate: '200.00' }])
    await addFood(sp2, '100.00')
    const plain = await issueSplitBill({ bookingId: sp2, mode: 'even', checkCount: 2 })
    check('split: without an override it still works, pricing the computed ₹400 session', !plain.error && plain.checkCount === 2)
    const sum = (await ownerPool.query(`select coalesce(sum(subtotal),0)::text as s from invoices where booking_id=$1`, [sp2])).rows[0].s
    check('split: the two checks add to 400 session + 100 food = 500', Number(sum) === 500)
  }
  await ownerPool.query('update tenants set industry=$2::tenant_industry where id=$1', [tenantId, originalIndustry])

  // ── M45 #2: void keeps the history, re-bill starts from the computed price; RLS ──
  {
    const vb = await makeBooking([{ hours: 2, rate: '200.00' }])
    const first = await bill(vb, ovr(300))
    check('M45 #2: override bill raised for the void/re-bill case', first.ok)
    if (first.ok) {
      await ownerPool.query(`update invoices set status='void' where id=$1`, [first.invoiceId])
      const voided = await invoiceRow(first.invoiceId)
      check('M45 #2: the voided invoice keeps its override history',
        voided.computed_session_charge === '400.00' && voided.billed_session_charge === '300.00' && voided.session_override_reason === 'Customer agreed a flat rate')
      check('M45 #2: its audit row is still there',
        (await ownerPool.query(`select 1 from audit_log where entity_id=$1 and action='invoice.session_override'`, [first.invoiceId])).rowCount === 1)
      const again = await bill(vb)
      check('M45 #2: a re-bill starts from the computed price (₹400 session, no override columns)', again.ok)
      if (again.ok) {
        const r2 = await invoiceRow(again.invoiceId)
        check('M45 #2: re-bill subtotal is the computed 400.00 and the override columns are null',
          Number(r2.subtotal) === 400 && r2.computed_session_charge === null && r2.billed_session_charge === null)
      }
    }

    // RLS: another tenant's member sees none of this tenant's invoices or override audit rows.
    const outsider = (await ownerPool.query<{ id: string }>(
      `insert into users (email,password_hash) values ('outsider@testsessovr.test','x')
       on conflict (email) do update set email=excluded.email returning id`,
    )).rows[0].id
    const seenByOutsider = await withUser(outsider, async (tx) => ({
      inv: (await tx.execute(sql`select 1 from invoices where tenant_id = ${tenantId} and billed_session_charge is not null`)).rows.length,
      aud: (await tx.execute(sql`select 1 from audit_log where tenant_id = ${tenantId} and action = 'invoice.session_override'`)).rows.length,
    }))
    check('M45 #2 RLS: an outsider reads no override invoices or audit rows', seenByOutsider.inv === 0 && seenByOutsider.aud === 0)
    const seenByOwner = await withUser(userId, async (tx) => ({
      inv: (await tx.execute(sql`select 1 from invoices where billed_session_charge is not null`)).rows.length,
      aud: (await tx.execute(sql`select 1 from audit_log where action = 'invoice.session_override'`)).rows.length,
    }))
    check('M45 #2 RLS: the tenant reads its own override rows', seenByOwner.inv > 0 && seenByOwner.aud > 0)
  }

  // ── M45 #4: the owner report ──────────────────────────────────────────────
  {
    const { getSessionOverridesReport } = await import('../lib/reports/session-overrides')
    const { getDailyRevenue, sumDailyRevenue, ReportAccessError } = await import('../lib/reports/daily-revenue')
    const { resolveDateRange } = await import('../lib/reports/date-range')
    const dayMs = 86_400_000
    const today = new Date()
    const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })
    const wide = resolveDateRange({ start: iso(new Date(today.getTime() - dayMs)), end: iso(new Date(today.getTime() + dayMs)) }, { timeZone: TZ })
    await ownerPool.query(`update memberships set full_name='Report Owner' where id=$1`, [membershipId])
    const rep = await getSessionOverridesReport(ctx as never, { range: wide })

    const auditRows = (await ownerPool.query(
      `select a.entity_id::text id from audit_log a where a.tenant_id=$1 and a.action='invoice.session_override'`, [tenantId])).rows.map((r) => r.id as string).sort()
    check('report: the list matches the audit rows one for one', JSON.stringify(rep.rows.map((r) => r.invoiceId).sort()) === JSON.stringify(auditRows) && auditRows.length > 0)

    const sample = rep.rows.find((r) => r.billed === 300 && r.computed === 400 && !r.voided)
    check('report: a row carries app price, billed price, difference, reason and who',
      !!sample && sample.difference === -100 && sample.reason.length >= 3 && sample.overriddenBy === 'Report Owner' && !!sample.bookingNumber)

    // Totals vs the invoices themselves (one per override; a split group counts once).
    const inv = (await ownerPool.query(
      `select distinct on (coalesce(bill_group_id::text, id::text))
              (billed_session_charge - computed_session_charge)::numeric as diff
         from invoices where tenant_id=$1 and billed_session_charge is not null and status <> 'void'
        order by coalesce(bill_group_id::text, id::text), bill_group_seq nulls first`, [tenantId])).rows.map((r) => Number(r.diff))
    const sumP = (xs: number[]) => paise(xs.reduce((n, x) => n + x, 0))
    check('report: totals tie to the live invoices (count, increases, decreases, net)',
      rep.totals.count === inv.length &&
      paise(rep.totals.increases) === sumP(inv.filter((x) => x > 0)) &&
      paise(rep.totals.decreases) === sumP(inv.filter((x) => x < 0)) &&
      paise(rep.totals.net) === sumP(inv))
    check('report: voided bills are listed but not totalled', rep.rows.some((r) => r.voided) && rep.totals.count === rep.rows.filter((r) => !r.voided).length)

    const past = await getSessionOverridesReport(ctx as never, { range: resolveDateRange({ start: '2020-01-01', end: '2020-01-31' }, { timeZone: TZ }) })
    check('report: a range with no overrides is empty', past.rows.length === 0 && past.totals.count === 0 && past.totals.net === 0)
    const tomorrow = iso(new Date(today.getTime() + 2 * dayMs))
    const future = await getSessionOverridesReport(ctx as never, { range: resolveDateRange({ start: tomorrow, end: tomorrow }, { timeZone: TZ }) })
    check('report: the date filter excludes a day with nothing issued on it', future.rows.length === 0)

    let denied = false
    try { await getSessionOverridesReport({ ...ctx, role: 'cashier' } as never, { range: wide }) } catch (e) { denied = e instanceof ReportAccessError }
    check('report: a cashier is refused', denied)

    // Revenue follows the billed amount, not the app's price.
    const revBefore = sumDailyRevenue(await getDailyRevenue(ctx as never, { range: wide }))
    const rb = await makeBooking([{ hours: 2, rate: '200.00' }])
    const billedInv = await bill(rb, ovr(300))
    if (billedInv.ok) {
      const row = await invoiceRow(billedInv.invoiceId)
      await ownerPool.query(
        `insert into payments (tenant_id,branch_id,invoice_id,method,amount,status) values ($1,$2,$3,'cash',$4,'captured')`,
        [tenantId, branchId, billedInv.invoiceId, row.total])
      const revAfter = sumDailyRevenue(await getDailyRevenue(ctx as never, { range: wide }))
      check('revenue: collected revenue rose by the billed total, not the app price',
        paise(revAfter.net - revBefore.net) === paise(Number(row.total)) && paise(revAfter.gross - revBefore.gross) === paise(300))
      check('revenue: the billed invoice total is below the app-price total', Number(row.subtotal) === 300)
    } else {
      check('revenue: override bill raised', false)
    }
  }

  // ── cleanup ───────────────────────────────────────────────────────────────
  await ownerPool.query('delete from tenants where id=$1', [tenantId])
  await ownerPool.query(`delete from users where email like '%@testsessovr.test'`)
  await ownerPool.end()
  await appPool.end()

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
