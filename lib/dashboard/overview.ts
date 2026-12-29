import 'server-only'
import { sql } from 'drizzle-orm'
import { unstable_cache } from 'next/cache'
import { withUser } from '@/db'
import type { ActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { addDays, todayInZone, zonedTimeToUtc } from '@/lib/booking/time'
import { loadRevenueDashboard } from '@/lib/reports/revenue'
import { loadPnlReport } from '@/lib/reports/pnl'

/**
 * The Overview page's data (first version).
 *
 * Money figures are NOT recomputed here: revenue, occupancy and profit come
 * straight from the same readers the Reports pages use (getRevenueDashboard,
 * getPnlReport), so the dashboard can never disagree with a report. What this
 * file adds is the operational "right now" reads, all RLS-scoped through
 * withUser() and all counted/limited in SQL.
 *
 * Revenue figures are manager-only (the readers refuse anyone else); everyone
 * else gets the operational half. Hiding is convenience — the readers and RLS
 * are the guard.
 *
 * Operational counts follow the member's branch: a member pinned to a branch
 * (ctx.branchId) sees that branch's bookings, deposits, stock, tasks, voids and
 * attendance; an owner/manager with no branch sees the whole tenant.
 */

export const PERIODS = [7, 30, 90] as const
export type Period = (typeof PERIODS)[number]

export type TrendPoint = { day: string; net: number; bookings: number }

/** The headline period: revenue, bookings, occupancy and what they are made of. */
export type CurrentMoney = {
  /** Whole-period, oldest first. */
  days: TrendPoint[]
  today: number
  yesterday: number
  total: number
  bookings: number
  /** Whole-period occupancy; null when nothing was bookable. */
  occupancyPercent: number | null
  /** Net revenue of the period split by what it was for. */
  split: { booking: number; food: number; membership: number; serviceCharge: number }
  /** 24 entries, hour 0–23, bookings starting that hour. */
  peakHours: { hour: number; bookings: number }[]
  topResources: { name: string; type: string; hours: number; bookings: number }[]
}

/** The period immediately before, for the dashed line and the "vs previous" deltas. */
export type PreviousMoney = {
  /** Same length as the current period. */
  prevDays: TrendPoint[]
  prevTotal: number
  prevBookings: number
  prevOccupancyPercent: number | null
}

/** Month-to-date P&L line, after expenses, other income and payroll. */
export type MonthMoney = { net: number; revenue: number; expenses: number; otherIncome: number }

/**
 * The money half of the Overview, in the parts widgets ask for separately. A part
 * nobody asked for is null AND was never queried.
 */
export type MoneyData = {
  period: Period
  current: CurrentMoney | null
  previous: PreviousMoney | null
  month: MonthMoney | null
}

/** Which money parts to load. */
export type MoneyNeeds = { current: boolean; previous: boolean; month: boolean }

export type LiveRow = {
  id: string
  bookingNumber: string
  customer: string | null
  resource: string | null
  /** ISO instant the session started (live) or starts (upcoming). */
  at: string
  /** ISO instant it is due to end, when known. */
  endsAt: string | null
}

export type AttentionItem = {
  key: string
  label: string
  count: number
  href: string
  /** Why it matters, one short line. */
  hint: string
}

export type OperationalOverview = {
  bookingsToday: number
  liveCount: number
  upcomingCount: number
  live: LiveRow[]
  upcoming: LiveRow[]
  attention: AttentionItem[]
  /** Manager-only. */
  staff: { clockedInToday: number; onShiftNow: number } | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** How long a manager's money figures are reused instead of re-running the report queries. */
const MONEY_KPI_CACHE_SECONDS = 60

/**
 * The money half, cached briefly. Building it runs up to five report queries
 * (revenue and bookings for this period and the one before, plus the month's
 * P&L), and every manager load, tab switch and refresh would repeat them for the
 * same answer. Keyed by tenant + user + period + which parts were asked for + the
 * tenant's local day, so one person's (RLS-scoped) figures can never answer for
 * another, a lean plan never reuses a fuller plan's entry, and the "today" column
 * rolls over at local midnight. Figures can be up to a minute old.
 *
 * Which parts to load comes from planOverview() (lib/dashboard/widgets.ts), which
 * already applied the plan: this reads the report data and does not decide access.
 */
export async function getMoneyData(ctx: ActiveContext, period: Period, needs: MoneyNeeds): Promise<MoneyData | null> {
  if (!isManager(ctx.role)) return null
  if (!needs.current && !needs.previous && !needs.month) return null
  const today = todayInZone(ctx.tenant.timezone)
  const parts = [needs.current, needs.previous, needs.month].map((n) => (n ? '1' : '0')).join('')
  return unstable_cache(() => computeMoneyData(ctx, period, needs), ['dashboard-money', ctx.tenant.id, ctx.user.id, String(period), parts, today], {
    revalidate: MONEY_KPI_CACHE_SECONDS,
  })()
}

async function computeMoneyData(ctx: ActiveContext, period: Period, needs: MoneyNeeds): Promise<MoneyData> {
  const tz = ctx.tenant.timezone
  const today = todayInZone(tz)
  const start = addDays(today, -(period - 1))
  const prevEnd = addDays(start, -1)
  const prevStart = addDays(prevEnd, -(period - 1))
  const monthStart = `${today.slice(0, 7)}-01`

  const pt = (d: { day: string; net: number; bookings: number }): TrendPoint => ({ day: d.day, net: d.net, bookings: d.bookings })

  // Sequential on purpose — each reader opens its own transaction on the small
  // shared pool (see getRevenueDashboard).
  let current: CurrentMoney | null = null
  if (needs.current) {
    const cur = await loadRevenueDashboard(ctx, { range: { start, end: today } })
    const days = cur.days.map(pt)
    const hours = new Map(cur.bookings.peakHours.map((h) => [h.hour, h.bookings]))
    const t = cur.revenueTotals
    current = {
      days,
      today: days[days.length - 1]?.net ?? 0,
      yesterday: days[days.length - 2]?.net ?? 0,
      total: round2(t.net),
      bookings: cur.bookings.totals.bookings,
      occupancyPercent: cur.bookings.totals.occupancyPercent,
      split: {
        booking: round2(t.bookingRevenue),
        food: round2(t.foodRevenue),
        membership: round2(t.membershipRevenue),
        serviceCharge: round2(t.serviceChargeRevenue),
      },
      peakHours: Array.from({ length: 24 }, (_, hour) => ({ hour, bookings: hours.get(hour) ?? 0 })),
      topResources: cur.bookings.topResources.slice(0, 5).map((r) => ({
        name: r.resourceName,
        type: r.resourceTypeName,
        hours: Math.round((r.minutes / 60) * 10) / 10,
        bookings: r.bookings,
      })),
    }
  }

  let previous: PreviousMoney | null = null
  if (needs.previous) {
    const prev = await loadRevenueDashboard(ctx, { range: { start: prevStart, end: prevEnd } })
    previous = {
      prevDays: prev.days.map(pt),
      prevTotal: round2(prev.revenueTotals.net),
      prevBookings: prev.bookings.totals.bookings,
      prevOccupancyPercent: prev.bookings.totals.occupancyPercent,
    }
  }

  let month: MonthMoney | null = null
  if (needs.month) {
    const pnl = await loadPnlReport(ctx, { start: monthStart, end: today })
    month = { net: pnl.netProfit, revenue: pnl.revenue.net, expenses: pnl.expenses.total, otherIncome: pnl.otherIncome.total }
  }

  return { period, current, previous, month }
}

type RawLive = {
  id: string
  booking_number: string
  customer_name: string | null
  resource: string | null
  at: Date | string
  ends_at: Date | string | null
}

const iso = (v: Date | string) => new Date(v).toISOString()
const toRow = (r: RawLive): LiveRow => ({
  id: r.id,
  bookingNumber: r.booking_number,
  customer: r.customer_name,
  resource: r.resource,
  at: iso(r.at),
  endsAt: r.ends_at ? iso(r.ends_at) : null,
})

/** Which operational parts to load. Attention needs the counts, so it loads them itself. */
export type OpsNeeds = { counts: boolean; live: boolean; upcoming: boolean; attention: boolean; staff: boolean }

/** Everything — the default, so a caller that does not narrow gets the full overview. */
export const ALL_OPS_NEEDS: OpsNeeds = { counts: true, live: true, upcoming: true, attention: true, staff: true }

export async function getOperationalOverview(
  ctx: ActiveContext,
  enabledModules: string[],
  needs: OpsNeeds = ALL_OPS_NEEDS,
): Promise<OperationalOverview> {
  const tz = ctx.tenant.timezone
  const tenantId = ctx.tenant.id
  const branchId = ctx.branchId
  /** `and <column> = <the member's branch>`; nothing for a member with no branch. */
  const inBranch = (column: string) => (branchId ? sql`and ${sql.raw(column)} = ${branchId}::uuid` : sql``)
  const manager = isManager(ctx.role)
  const today = todayInZone(tz)
  const dayStart = zonedTimeToUtc(today, '00:00', tz)
  const dayEnd = zonedTimeToUtc(addDays(today, 1), '00:00', tz)
  const now = new Date()
  const soon = new Date(now.getTime() + 2 * 60 * 60 * 1000)
  const lateCutoff = new Date(now.getTime() - 15 * 60 * 1000)

  // A booking's start = its first active slot, else the table-reservation time,
  // else check-in. Same "the day the guest is coming in" rule as the reports.
  const withStart = sql`
    select b.id, b.booking_number, b.customer_name, b.status, b.checked_in_at,
           coalesce(s.resource_name, r.name) as resource,
           coalesce(s.starts_at, b.reserved_for, b.checked_in_at, b.created_at) as at,
           coalesce(b.committed_end_at, s.ends_at) as ends_at
      from bookings b
      left join lateral (
        select resource_name, starts_at, ends_at from booking_slots
         where booking_id = b.id and active order by starts_at limit 1
      ) s on true
      left join resources r on r.id = b.resource_id
     where b.tenant_id = ${tenantId} ${inBranch('b.branch_id')}`

  return withUser(ctx.user.id, async (tx) => {
    const one = async <T>(q: ReturnType<typeof sql>) => (await tx.execute(q)).rows as T[]

    const wantCounts = needs.counts || needs.attention
    const [counts] = wantCounts ? await one<{ today: number; live: number; upcoming: number; late: number; pending: number }>(sql`
      select count(*) filter (where status in ('confirmed','checked_in','completed','pending_payment')
                                and at >= ${dayStart} and at < ${dayEnd})::int as today,
             count(*) filter (where status = 'checked_in')::int as live,
             count(*) filter (where status = 'confirmed' and at >= ${now} and at < ${soon})::int as upcoming,
             count(*) filter (where status = 'confirmed' and at < ${lateCutoff} and at >= ${dayStart})::int as late,
             count(*) filter (where status = 'pending_payment')::int as pending
        from (${withStart}) x`) : []

    const live = needs.live ? await one<RawLive>(sql`
      select * from (${withStart}) x where status = 'checked_in' order by at limit 6`) : []
    const upcoming = needs.upcoming ? await one<RawLive>(sql`
      select * from (${withStart}) x
       where status = 'confirmed' and at >= ${now} and at < ${soon} order by at limit 6`) : []

    const attention: AttentionItem[] = []
    const push = (key: string, label: string, count: number, href: string, hint: string) => {
      if (count > 0) attention.push({ key, label, count, href, hint })
    }
    if (needs.attention) {
      push('late', 'Late arrivals', counts?.late ?? 0, '/dashboard/bookings', 'Confirmed, started 15+ min ago, not checked in')
      push('pending', 'Awaiting payment', counts?.pending ?? 0, '/dashboard/bookings', 'Bookings held until paid')
    }

    let staff: OperationalOverview['staff'] = null
    if (manager && needs.attention) {
      const [dep] = await one<{ n: number }>(sql`
        select count(*)::int as n from bookings
         where tenant_id = ${tenantId} and deposit_review_required ${inBranch('branch_id')}`)
      push('deposit', 'Deposit reviews', dep?.n ?? 0, '/dashboard/bookings', 'Customer cancelled a booking with a deposit held')

      if (enabledModules.includes('module.inventory')) {
        const [stock] = await one<{ n: number }>(sql`
          select count(*)::int as n from stock_items
           where tenant_id = ${tenantId} and active and reorder_level > 0 and quantity <= reorder_level ${inBranch('branch_id')}`)
        push('stock', 'Low stock', stock?.n ?? 0, '/dashboard/inventory', 'At or below the reorder level')
      }

      const [tk] = await one<{ n: number }>(sql`
        select count(*)::int as n from tasks
         where tenant_id = ${tenantId} and status <> 'done' and due_date < ${today}
           ${branchId ? sql`and (branch_id = ${branchId}::uuid or branch_id is null)` : sql``}`)
      push('tasks', 'Overdue tasks', tk?.n ?? 0, '/dashboard/tasks', 'Past their due date')

      if (ctx.tenant.industry === 'restaurant') {
        const [vr] = await one<{ n: number }>(sql`
          select count(*)::int as n from order_item_void_requests v
           where v.tenant_id = ${tenantId} and v.status = 'pending'
             ${branchId ? sql`and exists (select 1 from order_items oi join orders o on o.id = oi.order_id
                                          where oi.id = v.order_item_id and o.branch_id = ${branchId}::uuid)` : sql``}`)
        push('voids', 'Void/comp requests', vr?.n ?? 0, '/dashboard/orders/void-requests', 'Waiting for your decision')
      }
    }

    if (manager && needs.staff) {
      const [att] = await one<{ clocked: number; on_shift: number }>(sql`
        select count(*)::int as clocked,
               count(*) filter (where clock_out is null)::int as on_shift
          from attendance
         where tenant_id = ${tenantId} and work_date = ${today} and clock_in is not null ${inBranch('branch_id')}`)
      staff = { clockedInToday: att?.clocked ?? 0, onShiftNow: att?.on_shift ?? 0 }
    }

    return {
      bookingsToday: counts?.today ?? 0,
      liveCount: counts?.live ?? 0,
      upcomingCount: counts?.upcoming ?? 0,
      live: live.map(toRow),
      upcoming: upcoming.map(toRow),
      attention,
      staff,
    }
  })
}
