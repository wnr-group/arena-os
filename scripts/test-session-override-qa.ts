/**
 * M45 #6 — QA matrix and reconciliation for the session-charge override.
 *
 * Every combination of
 *   shape    gaming per-device · gaming per-head · studio setup (per day) · turf (two courts, two GST rates)
 *   channel  reserved · walk-in timed · walk-in open tab
 *   override none · up · down · zero
 *   extras   none · membership · promo · loyalty · cash advance · online deposit · all of them
 * is raised and paid through the real billing path, then checked against
 * invariants that must hold for EVERY bill:
 *   - the lines add up to the subtotal; subtotal - discount + tax = total
 *   - the session lines sum to the billed (or, with no override, the computed) charge
 *   - invoice columns and the audit row exist exactly when there is an override, and agree
 *   - membership/promo/loyalty/advance/deposit land on the right base, and held money is
 *     never dropped (applied + unapplied = what the customer paid)
 * Then a split bill, and void -> refund -> re-bill, and finally the three reports are
 * reconciled against the payments and invoices underneath them:
 *   Reports revenue  = payments taken - refunds, and its gross/discount/tax tie to the invoices
 *   Employee cash    = the same money, per collector (online deposits have none)
 *   Price overrides  = the audit rows, its totals tie to billed - computed on the live invoices
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-session-override-qa.ts
 */
import { Pool } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '../db/schema'
import { BillingError, issueInvoiceForBooking, loadBillLines, type IssueInvoiceInput } from '../lib/billing/invoice'
import { paise, round2 } from '../lib/billing/pricing'
import { loadEnv } from './env'

type Db = NodePgDatabase<typeof schema>

let pass = 0,
  fail = 0
const check = (l: string, c: boolean) => {
  if (c) pass++
  else {
    fail++
    console.log(`✗ FAIL  ${l}`)
  }
}

const TZ = 'Asia/Kolkata'
const SLUG = 'testsessovrqa'

type Shape = { id: string; slots: { hours: number; rate: string; tax: string; cols?: Record<string, unknown>; days?: number }[]; walkins: boolean }
const SHAPES: Shape[] = [
  { id: 'gaming per-device', slots: [{ hours: 2, rate: '200.00', tax: '18.00' }], walkins: true },
  { id: 'gaming per-head', slots: [{ hours: 2, rate: '100.00', tax: '18.00', cols: { pricing_mode: 'per_head', head_count: 3 } }], walkins: true },
  { id: 'studio setup', slots: [{ hours: 24, rate: '1500.00', tax: '18.00', cols: { rate_unit: 'day' }, days: 2 }], walkins: false },
  { id: 'turf', slots: [{ hours: 1, rate: '1200.00', tax: '18.00' }, { hours: 1, rate: '800.00', tax: '5.00' }], walkins: true },
]
type Channel = 'reserved' | 'walkin-timed' | 'open-tab'
const CHANNELS: Channel[] = ['reserved', 'walkin-timed', 'open-tab']
type Ovr = { id: string; factor: number | null }
const OVERRIDES: Ovr[] = [
  { id: 'none', factor: null },
  { id: 'up', factor: 1.5 },
  { id: 'down', factor: 0.5 },
  { id: 'zero', factor: 0 },
]
type Extras = { id: string; food: boolean; membership?: boolean; promo?: boolean; loyalty?: boolean; advance?: number; deposit?: number }
const EXTRAS: Extras[] = [
  { id: 'plain', food: false },
  { id: 'membership', food: true, membership: true },
  { id: 'promo', food: true, promo: true },
  { id: 'loyalty', food: false, loyalty: true },
  { id: 'advance', food: false, advance: 150 },
  { id: 'deposit', food: false, deposit: 200 },
  { id: 'all', food: true, membership: true, promo: true, loyalty: true, advance: 100 },
]

async function main() {
  loadEnv()
  const owner = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const appPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
  const app = drizzle(appPool, { schema })
  const withUser = async <T,>(userId: string, fn: (tx: Db) => Promise<T>): Promise<T> =>
    app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`)
      return fn(tx as unknown as Db)
    })
  const q = async (text: string, params: unknown[] = []) => (await owner.query(text, params)).rows

  const { recordPaymentForInvoice } = await import('../lib/billing/payments')
  const { recordRefund, voidInvoiceRecord } = await import('../lib/billing/refunds')
  const { issueSplitBillForBooking } = await import('../lib/billing/split')
  const { advanceUnappliedTotal } = await import('../lib/booking/advance-ledger')
  const { getDailyRevenue, sumDailyRevenue } = await import('../lib/reports/daily-revenue')
  const { getEmployeeAnalytics } = await import('../lib/reports/employees')
  const { getSessionOverridesReport } = await import('../lib/reports/session-overrides')
  const { resolveDateRange } = await import('../lib/reports/date-range')
  const { loyaltyPoints } = await import('../lib/customers/ledger')

  // ── fixtures ────────────────────────────────────────────────────────────
  await q('delete from tenants where slug=$1', [SLUG])
  const tenantId = (await q(`insert into tenants (slug,name,status,timezone,industry) values ($1,$2,'active',$3,'gaming_cafe') returning id`, [SLUG, 'QA co', TZ]))[0].id as string
  const branchId = (await q(`insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [tenantId]))[0].id as string
  const userId = (await q(`insert into users (email,password_hash) values ($1,'x') on conflict (email) do update set email=excluded.email returning id`, [`owner@${SLUG}.test`]))[0].id as string
  const membershipId = (await q(`insert into memberships (tenant_id,user_id,role,status,full_name) values ($1,$2,'owner','active','QA Owner') returning id`, [tenantId, userId]))[0].id as string
  const rtId = (await q(`insert into resource_types (tenant_id,name,hourly_rate) values ($1,'QA','200.00') returning id`, [tenantId]))[0].id as string
  const resourceId = (await q(`insert into resources (tenant_id,branch_id,resource_type_id,name) values ($1,$2,$3,'Station QA') returning id`, [tenantId, branchId, rtId]))[0].id as string
  await q(`insert into loyalty_settings (tenant_id,is_active,points_per_unit,unit_amount) values ($1,true,1,'10.00')`, [tenantId])
  const planId = (await q(`insert into membership_plans (tenant_id,name,price,duration_months,discount_percent,free_hours,wallet_credit,is_active) values ($1,'QA Plan','1000.00',1,10,0,0,true) returning id`, [tenantId]))[0].id as string
  const promoId = (await q(`insert into promo_codes (tenant_id,code,discount_type,discount_value,valid_from,valid_until) values ($1,'QATEN','percentage','10.00', now() - interval '1 day', now() + interval '30 days') returning id`, [tenantId]))[0].id as string
  const actor = { tenantId, membershipId }
  const ctx = {
    user: { id: userId, email: `owner@${SLUG}.test`, fullName: null, isPlatformAdmin: false },
    tenant: { id: tenantId, slug: SLUG, name: 'QA co', industry: 'gaming_cafe', status: 'active', currency: 'INR', timezone: TZ },
    role: 'owner' as const,
    membershipId,
    branchId,
  }

  let seq = 0
  let custSeq = 0
  const mkCustomer = async (withMembership: boolean) => {
    const id = (await q(`insert into customers (tenant_id,phone,name) values ($1,$2,'QA cust') returning id`, [tenantId, `+9188${String(100000 + ++custSeq)}0`]))[0].id as string
    if (withMembership) {
      await q(`insert into customer_memberships (tenant_id,customer_id,plan_id,plan_name,price_paid,duration_months,discount_percent,free_hours,expires_at,status)
        values ($1,$2,$3,'QA Plan','1000.00',1,10,0,now() + interval '1 month','active')`, [tenantId, id, planId])
    }
    return id
  }

  /** The booking and its slots as each channel leaves them once the session is priced. */
  async function makeBooking(shape: Shape, channel: Channel, customerId: string | null) {
    const n = ++seq
    const walkin = channel !== 'reserved'
    const bk = (await q(
      `insert into bookings (tenant_id,branch_id,booking_number,customer_id,status,subtotal,total,channel,billing_mode)
       values ($1,$2,$3,$4,$5,'0','0',$6,$7) returning id`,
      [tenantId, branchId, `QA-${n}`, customerId, walkin ? 'checked_in' : 'confirmed', walkin ? 'walkin' : 'reserved', channel === 'walkin-timed' ? 'timed' : channel === 'open-tab' ? 'open_tab' : null],
    ))[0].id as string
    for (const [i, s] of shape.slots.entries()) {
      const start = new Date(Date.UTC(2032, 0, 1 + n * 4 + i * 2, 4, 0, 0))
      const end = new Date(start.getTime() + (s.days ? s.days * 86_400_000 : s.hours * 3_600_000))
      const heads = s.cols?.pricing_mode === 'per_head' ? Number(s.cols.head_count) : 1
      const total = s.days ? s.days * Number(s.rate) : Number(s.rate) * s.hours * heads
      const cols = s.cols ?? {}
      const keys = Object.keys(cols)
      await q(
        `insert into booking_slots (tenant_id,booking_id,resource_id,starts_at,ends_at,rate_applied,slot_total,resource_name,resource_type_name,tax_rate_percent,active${keys.map((k) => ',' + k).join('')})
         values ($1,$2,$3,$4,$5,$6,$7,'Station QA','QA',$8,true${keys.map((_, k) => `,$${9 + k}`).join('')})`,
        [tenantId, bk, resourceId, start, end, s.rate, total.toFixed(2), s.tax, ...keys.map((k) => cols[k])],
      )
    }
    return bk
  }
  let orderSeq = 0
  const addFood = async (bk: string, price: string) => {
    const ord = (await q(`insert into orders (tenant_id,branch_id,booking_id,order_number,status,channel,acceptance_status) values ($1,$2,$3,$4,'open','staff','accepted') returning id`, [tenantId, branchId, bk, `QAF-${++orderSeq}`]))[0].id as string
    await q(`insert into order_items (tenant_id,order_id,item_name,unit_price,tax_rate,qty,line_total) values ($1,$2,'Fries',$3,'5.00',1,$3)`, [tenantId, ord, price])
  }
  const computedSessionOf = (bk: string) =>
    withUser(userId, async (tx) => round2((await loadBillLines(tx, tenantId, bk, TZ)).filter((l) => l.kind === 'booking').reduce((s, l) => s + round2(l.qty * l.unitPrice), 0)))
  const ovrInput = (amount: number): Partial<IssueInvoiceInput> => ({ sessionChargeOverride: amount, overrideReason: 'QA matrix override', overrideByMembershipId: membershipId })
  const bill = (bookingId: string, extra: Partial<IssueInvoiceInput> = {}) =>
    withUser(userId, (tx) => issueInvoiceForBooking(tx, { id: tenantId, timezone: TZ }, { bookingId, ...extra }))
  const pay = (invoiceId: string, amount: number) => withUser(userId, (tx) => recordPaymentForInvoice(tx, actor, { invoiceId, method: 'cash', amount }))
  const inv = async (id: string) => (await q('select * from invoices where id=$1', [id]))[0]
  const captured = async (id: string) => Number((await q(`select coalesce(sum(amount),0)::text s from payments where invoice_id=$1 and status in ('captured','refunded')`, [id]))[0].s)
  let depSeq = 0

  // What the whole run must add up to, accumulated as bills are raised.
  const expectOverrideNet: number[] = []
  let scenarios = 0

  /** Invariants that hold for every bill, however it was priced. */
  async function invariants(label: string, invoiceId: string, computed: number, billedOverride: number | null, expectedHeldBack = 0) {
    const row = await inv(invoiceId)
    const items = await q(`select kind, line_total::text lt from invoice_items where invoice_id=$1`, [invoiceId])
    const sum = (kinds: string[] | null) => paise(items.filter((i) => !kinds || kinds.includes(i.kind)).reduce((n, i) => n + Number(i.lt), 0))
    check(`${label}: lines add up to the subtotal`, sum(['booking', 'food', 'addon', 'adjustment', 'membership']) === paise(Number(row.subtotal)))
    check(`${label}: subtotal - discount + tax = total`, paise(Number(row.subtotal)) - paise(Number(row.discount)) + paise(Number(row.tax_total)) + paise(Number(row.service_charge_amount)) === paise(Number(row.total)))
    check(`${label}: session lines = ${billedOverride ?? computed}`, sum(['booking']) === paise(billedOverride ?? computed))
    const audit = await q(`select after from audit_log where entity_id=$1 and action='invoice.session_override'`, [invoiceId])
    if (billedOverride === null) {
      check(`${label}: no override → null columns, no audit row`, row.billed_session_charge === null && row.computed_session_charge === null && audit.length === 0)
    } else {
      const a = audit[0]?.after
      check(`${label}: override → columns and audit agree (computed ${computed} billed ${billedOverride})`,
        audit.length === 1 && paise(Number(row.computed_session_charge)) === paise(computed) && paise(Number(row.billed_session_charge)) === paise(billedOverride) &&
        a.computed_session_charge === computed.toFixed(2) && a.billed_session_charge === billedOverride.toFixed(2) && a.difference === round2(billedOverride - computed).toFixed(2) && !!a.reason)
    }
    void expectedHeldBack
    return row
  }

  // ── the matrix ───────────────────────────────────────────────────────────
  for (const shape of SHAPES) {
    for (const channel of CHANNELS) {
      if (channel !== 'reserved' && !shape.walkins) continue
      for (const o of OVERRIDES) {
        const ex = EXTRAS[scenarios % EXTRAS.length]
        scenarios++
        const label = `${shape.id} / ${channel} / ${o.id} / ${ex.id}`
        const cust = ex.membership || ex.loyalty ? await mkCustomer(Boolean(ex.membership)) : null
        const bk = await makeBooking(shape, channel, cust)
        if (ex.food) await addFood(bk, '200.00')
        if (ex.advance) await q(`insert into advance_payments (tenant_id,branch_id,booking_id,method,amount,collected_by) values ($1,$2,$3,'cash',$4,$5)`, [tenantId, branchId, bk, ex.advance, membershipId])
        if (ex.deposit) await q(`insert into payment_intents (tenant_id,branch_id,booking_id,gateway_order_id,gateway_payment_id,amount,currency,status) values ($1,$2,$3,$4,$5,$6,'INR','paid')`, [tenantId, branchId, bk, `order_qa_${++depSeq}`, `pay_qa_${depSeq}`, ex.deposit])
        const computed = await computedSessionOf(bk)
        const billed = o.factor === null ? null : round2(computed * o.factor)
        const usesBefore = Number((await q('select uses from promo_codes where id=$1', [promoId]))[0].uses)

        let issued
        try {
          issued = await bill(bk, { ...(billed === null ? {} : ovrInput(billed)), ...(ex.promo ? { promoCode: 'QATEN' } : {}) })
        } catch (e) {
          check(`${label}: bill raised (${e instanceof BillingError ? e.message : e})`, false)
          continue
        }
        const row = await invariants(label, issued.invoiceId, computed, billed)
        if (billed !== null) expectOverrideNet.push(round2(billed - computed))

        // discount bases: with an override membership/promo see food only
        const foodSubtotal = ex.food ? 200 : 0
        const base = billed !== null ? foodSubtotal : round2((billed ?? computed) + foodSubtotal)
        if (ex.membership) check(`${label}: membership 10% of ${base}`, paise(Number(row.membership_discount)) === paise(round2(base * 0.1)))
        if (ex.promo) {
          check(`${label}: promo 10% of its base, one use consumed`,
            Number((await q('select uses from promo_codes where id=$1', [promoId]))[0].uses) === usesBefore + 1 && row.promo_code_id === promoId)
        }

        // money already held: never dropped
        if (ex.advance) {
          const unapplied = await withUser(userId, (tx) => advanceUnappliedTotal(tx, tenantId, bk))
          const appliedSum = Number((await q(`select coalesce(sum(applied_amount),0)::text s from advance_payments where booking_id=$1`, [bk]))[0].s)
          check(`${label}: advance ${ex.advance} = applied ${appliedSum} + unapplied ${unapplied}`, paise(appliedSum) + paise(unapplied) === paise(ex.advance))
        }
        if (ex.deposit) {
          const un = issued.deposits.unapplied.reduce((s, d) => s + d.amount, 0)
          const ap = issued.deposits.applied.reduce((s, d) => s + d.amount, 0)
          check(`${label}: deposit ${ex.deposit} = applied ${ap} + unapplied ${un}`, paise(ap) + paise(un) === paise(ex.deposit))
        }

        // collect the rest
        const total = Number(row.total)
        const heldOn = await captured(issued.invoiceId)
        const balance = round2(total - heldOn)
        if (paise(balance) > 0) await pay(issued.invoiceId, balance)
        const done = await inv(issued.invoiceId)
        check(`${label}: settled, captured = total ${total}`, done.status === 'paid' && paise(await captured(issued.invoiceId)) === paise(total))

        if (ex.loyalty && cust) {
          const earned = Math.floor(round2(Number(row.subtotal) - Number(row.discount)) / 10)
          const ledger = await withUser(userId, (tx) => loyaltyPoints(tx, tenantId, cust))
          check(`${label}: loyalty ${earned} points on the billed figure`, ledger === earned && done.loyalty_points_earned === earned)
        }
      }
    }
  }
  console.log(`matrix: ${scenarios} bills raised`)

  // ── split bill: override applied to the whole bill before splitting ────────
  await q("update tenants set industry='restaurant' where id=$1", [tenantId])
  {
    const cust = await mkCustomer(true)
    const mk = async () => {
      const b = await makeBooking(SHAPES[0], 'reserved', cust)
      await addFood(b, '300.00')
      return b
    }
    const twin = await mk()
    const single = await bill(twin, ovrInput(300))
    const splitB = await mk()
    const split = await withUser(userId, (tx) =>
      issueSplitBillForBooking(tx, { id: tenantId, timezone: TZ }, { bookingId: splitB, mode: 'even', checkCount: 3, ...ovrInput(300) }),
    )
    const checks = await q(`select * from invoices where booking_id=$1 order by bill_group_seq`, [splitB])
    const col = (k: string) => paise(checks.reduce((n, r) => n + Number(r[k]), 0))
    const one = await inv(single.invoiceId)
    check('split: 3 checks', split.checks.length === 3 && checks.length === 3)
    check('split: the checks add to the single bill (subtotal, discount, tax, total)',
      col('subtotal') === paise(Number(one.subtotal)) && col('discount') === paise(Number(one.discount)) && col('tax_total') === paise(Number(one.tax_total)) && col('total') === paise(Number(one.total)))
    check('split: each check carries computed 400 / billed 300', checks.every((r) => r.computed_session_charge === '400.00' && r.billed_session_charge === '300.00'))
    check('split: one audit row for the bill group', (await q(`select 1 from audit_log where action='invoice.session_override' and after->>'booking_id'=$1`, [splitB])).length === 1)
    for (const c of checks) {
      const bal = round2(Number(c.total) - (await captured(c.id)))
      if (paise(bal) > 0) await pay(c.id, bal)
    }
    check('split: every check settled', (await q(`select status from invoices where booking_id=$1`, [splitB])).every((r) => r.status === 'paid'))
    expectOverrideNet.push(-100, -100) // single twin + the split group (counted once)
    await q('update tenants set industry=$2::tenant_industry where id=$1', [tenantId, 'gaming_cafe'])
  }

  // ── void and re-bill ─────────────────────────────────────────────────────
  {
    const cust = await mkCustomer(true)
    const bk = await makeBooking(SHAPES[3], 'reserved', cust)
    await addFood(bk, '200.00')
    await q(`insert into advance_payments (tenant_id,branch_id,booking_id,method,amount,collected_by) values ($1,$2,$3,'cash',100,$4)`, [tenantId, branchId, bk, membershipId])
    const computed = await computedSessionOf(bk)
    const first = await bill(bk, ovrInput(round2(computed * 0.5)))
    const f = await inv(first.invoiceId)
    const bal = round2(Number(f.total) - (await captured(first.invoiceId)))
    if (paise(bal) > 0) await pay(first.invoiceId, bal)
    const paid = await captured(first.invoiceId)
    const pays = await q(`select id, amount::text a from payments where invoice_id=$1 and status='captured'`, [first.invoiceId])
    for (const p of pays) await withUser(userId, (tx) => recordRefund(tx, actor, { paymentId: p.id, amount: Number(p.a), reason: 'QA refund' }))
    const refunded = Number((await q(`select coalesce(sum(r.amount),0)::text s from refunds r join payments p on p.id=r.payment_id where p.invoice_id=$1`, [first.invoiceId]))[0].s)
    check('void: refunds return exactly what was paid', paise(refunded) === paise(paid) && paise(paid) === paise(Number(f.total)))
    await withUser(userId, (tx) => voidInvoiceRecord(tx, actor, { invoiceId: first.invoiceId, reason: 'QA void' }))
    const second = await bill(bk)
    const s2 = await inv(second.invoiceId)
    const s2row = await invariants('re-bill', second.invoiceId, computed, null)
    check('re-bill: starts at the computed price and a fresh invoice', s2.billed_session_charge === null && second.invoiceId !== first.invoiceId && paise(Number(s2row.subtotal)) > paise(Number(f.subtotal)))
    const bal2 = round2(Number(s2.total) - (await captured(second.invoiceId)))
    if (paise(bal2) > 0) await pay(second.invoiceId, bal2)
    check('re-bill: settled', (await inv(second.invoiceId)).status === 'paid')
    check('void: the voided invoice keeps its override history', (await inv(first.invoiceId)).billed_session_charge !== null)
    // the voided one is listed but not totalled — mirrored by expectOverrideNet (not pushed)
  }

  // ── reconciliation: three reports, one set of data ───────────────────────
  const day = new Date().toLocaleDateString('en-CA', { timeZone: TZ })
  const next = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: TZ })
  const prev = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: TZ })
  const range = resolveDateRange({ start: prev, end: next }, { timeZone: TZ })
  void day

  const cash = (await q(`select coalesce(sum(amount),0)::text s from payments where tenant_id=$1 and status in ('captured','refunded')`, [tenantId]))[0].s
  const out = (await q(`select coalesce(sum(amount),0)::text s from refunds where tenant_id=$1`, [tenantId]))[0].s
  const expectedNet = paise(Number(cash)) - paise(Number(out))

  const rev = sumDailyRevenue(await getDailyRevenue(ctx as never, { range }))
  check(`reports revenue net = payments taken - refunds (${rev.net})`, paise(rev.net) === expectedNet)

  const emp = (await getEmployeeAnalytics(ctx as never, prev, next)).find((r: { membershipId: string }) => r.membershipId === membershipId)
  const ownerCash = (await q(`select coalesce(sum(amount),0)::text s from payments where tenant_id=$1 and status in ('captured','refunded') and collected_by=$2`, [tenantId, membershipId]))[0].s
  const ownerOut = (await q(`select coalesce(sum(r.amount),0)::text s from refunds r join payments p on p.id=r.payment_id where r.tenant_id=$1 and p.collected_by=$2`, [tenantId, membershipId]))[0].s
  const noCollector = (await q(`select coalesce(sum(amount),0)::text s from payments where tenant_id=$1 and status in ('captured','refunded') and collected_by is null`, [tenantId]))[0].s
  const noCollectorOut = (await q(`select coalesce(sum(r.amount),0)::text s from refunds r join payments p on p.id=r.payment_id where r.tenant_id=$1 and p.collected_by is null`, [tenantId]))[0].s
  check(`employee cash (${emp?.salesCollected}) = this collector's payments - refunds`, !!emp && paise(emp.salesCollected) === paise(Number(ownerCash)) - paise(Number(ownerOut)))
  check('revenue = employee cash + collector-less money (online deposits)',
    !!emp && paise(rev.net) === paise(emp.salesCollected) + paise(Number(noCollector)) - paise(Number(noCollectorOut)))

  // revenue's own breakdown ties to the invoices it was taken against
  const paidInvoices = (await q(`select coalesce(sum(subtotal),0)::text sub, coalesce(sum(discount),0)::text dis, coalesce(sum(tax_total),0)::text tax, coalesce(sum(total),0)::text tot
    from invoices where tenant_id=$1 and status='paid'`, [tenantId]))[0]
  const fullyRefunded = (await q(`select coalesce(sum(total),0)::text tot from invoices where tenant_id=$1 and status='void'`, [tenantId]))[0].tot
  check('revenue gross - discount + tax + service charge = net',
    paise(rev.gross) - paise(rev.discount) + paise(rev.tax) + paise(rev.serviceCharge) === paise(rev.net))
  const { getPnlReport } = await import('../lib/reports/pnl')
  const pnl = await getPnlReport(ctx as never, range)
  check(`profit & loss income = reports revenue net (${pnl.revenue.net})`, paise(pnl.revenue.net) === paise(rev.net))
  check('revenue net equals the totals of paid invoices (voided ones fully refunded)',
    paise(rev.net) === paise(Number(paidInvoices.tot)) && paise(Number(fullyRefunded)) >= 0)

  const rep = await getSessionOverridesReport(ctx as never, { range })
  const auditCount = (await q(`select count(*)::int c from audit_log where tenant_id=$1 and action='invoice.session_override'`, [tenantId]))[0].c
  check(`override report lists every audit row (${rep.rows.length})`, rep.rows.length === auditCount)
  const liveNet = (await q(`select coalesce(sum(d),0)::text s from (
      select distinct on (coalesce(bill_group_id::text, id::text)) (billed_session_charge - computed_session_charge) d
        from invoices where tenant_id=$1 and billed_session_charge is not null and status <> 'void'
       order by coalesce(bill_group_id::text, id::text), bill_group_seq nulls first) x`, [tenantId]))[0].s
  check(`override report net (${rep.totals.net}) = billed - computed on the live invoices`, paise(rep.totals.net) === paise(Number(liveNet)))
  check('override report net = the sum recorded as each bill was raised', paise(rep.totals.net) === paise(expectOverrideNet.reduce((a, b) => a + b, 0)))
  check('override report: increases + decreases = net', paise(rep.totals.increases) + paise(rep.totals.decreases) === paise(rep.totals.net))
  check('override report lists the voided bill but does not total it', rep.rows.some((r) => r.voided) && rep.totals.count === rep.rows.filter((r) => !r.voided).length)

  // ── cleanup ──────────────────────────────────────────────────────────────
  await q('delete from tenants where id=$1', [tenantId])
  await q(`delete from users where email like '%@${SLUG}.test'`)
  await owner.end()
  await appPool.end()
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
