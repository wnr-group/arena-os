import 'server-only'
import { sql } from 'drizzle-orm'
import { withUser } from '@/db'
import type { ActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { ReportAccessError } from './daily-revenue'
import type { DateRange } from './date-range'
import { round2 } from './restaurant-rules'

/**
 * Price overrides report (M45 #4): every manual session charge in a date range —
 * when, which booking, who, the app's price, the billed price, the difference
 * and why. Owner/manager only (a cashier can OVERRIDE a price but not review
 * them).
 *
 * ── SOURCE ──────────────────────────────────────────────────────────────────
 * The `invoice.session_override` audit_log rows — one per overridden bill (a
 * split bill writes one for the whole group), so the list IS the audit trail.
 * The date is the invoice's issue day in the branch's own time zone. Revenue and
 * P&L read the billed invoice amounts, so nothing here feeds back into them.
 *
 * A voided bill stays in the list (history is never hidden) but is flagged and
 * left out of the increase/decrease totals, which then tie to the live invoices.
 */

export type SessionOverrideRow = {
  auditId: string
  invoiceId: string
  invoiceNumber: string
  /** Issue day in the branch's time zone, `YYYY-MM-DD`. */
  date: string
  bookingId: string | null
  bookingNumber: string | null
  overriddenBy: string
  computed: number
  billed: number
  /** billed - computed; positive = charged more than the app price. */
  difference: number
  reason: string
  voided: boolean
}

export type SessionOverridesReport = {
  range: DateRange
  rows: SessionOverrideRow[]
  /** Counts and totals over live (non-void) bills only. */
  totals: { count: number; increases: number; decreases: number; net: number; increaseCount: number; decreaseCount: number }
}

const num = (v: unknown): number => Number(v ?? 0)

export async function getSessionOverridesReport(
  ctx: ActiveContext,
  options: { range: DateRange },
): Promise<SessionOverridesReport> {
  if (!isManager(ctx.role)) throw new ReportAccessError('Only owners and managers can view reports.')
  const { range } = options

  const result = await withUser(ctx.user.id, (tx) =>
    tx.execute(sql`
      select a.id::text                                        as audit_id,
             i.id::text                                        as invoice_id,
             i.invoice_number                                  as invoice_number,
             ((i.issued_at at time zone coalesce(br.timezone, t.timezone))::date)::text as day,
             i.booking_id::text                                as booking_id,
             bk.booking_number                                 as booking_number,
             coalesce(m.full_name, m.email, 'Unknown')         as overridden_by,
             (a.after->>'computed_session_charge')::numeric    as computed,
             (a.after->>'billed_session_charge')::numeric      as billed,
             coalesce(a.after->>'reason', '')                  as reason,
             (i.status = 'void')                               as voided
        from public.audit_log a
        join public.invoices i on i.id = a.entity_id and i.tenant_id = a.tenant_id
        join public.branches br on br.id = i.branch_id
        join public.tenants t on t.id = i.tenant_id
        left join public.bookings bk on bk.id = i.booking_id and bk.tenant_id = i.tenant_id
        left join public.memberships m on m.id = a.actor_membership_id
       where a.tenant_id = ${ctx.tenant.id}
         and a.action = 'invoice.session_override'
         and a.entity_type = 'invoice'
         and i.issued_at is not null
         and ((i.issued_at at time zone coalesce(br.timezone, t.timezone))::date)
             between ${range.start}::date and ${range.end}::date
       order by i.issued_at desc, a.id
    `),
  )

  const rows: SessionOverrideRow[] = (result.rows as Record<string, unknown>[]).map((r) => {
    const computed = round2(num(r.computed))
    const billed = round2(num(r.billed))
    return {
      auditId: String(r.audit_id),
      invoiceId: String(r.invoice_id),
      invoiceNumber: String(r.invoice_number),
      date: String(r.day),
      bookingId: (r.booking_id as string | null) ?? null,
      bookingNumber: (r.booking_number as string | null) ?? null,
      overriddenBy: String(r.overridden_by),
      computed,
      billed,
      difference: round2(billed - computed),
      reason: String(r.reason),
      voided: Boolean(r.voided),
    }
  })

  const live = rows.filter((r) => !r.voided)
  const increases = live.filter((r) => r.difference > 0)
  const decreases = live.filter((r) => r.difference < 0)
  return {
    range,
    rows,
    totals: {
      count: live.length,
      increases: round2(increases.reduce((s, r) => s + r.difference, 0)),
      decreases: round2(decreases.reduce((s, r) => s + r.difference, 0)),
      net: round2(live.reduce((s, r) => s + r.difference, 0)),
      increaseCount: increases.length,
      decreaseCount: decreases.length,
    },
  }
}
