import 'server-only'
import { and, asc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm'
import { withUser } from '@/db'
import { attendance, bookings, memberships, payments, refunds, shifts } from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { requireEntitlement } from '@/lib/platform/entitlement-guard'
import { ReportAccessError } from './daily-revenue'
import { addDays, todayInZone, zonedTimeToUtc } from '@/lib/booking/time'
import { ensureTenantRoster } from '@/lib/roster/ensure'

export type EmployeeAnalyticsRow = {
  membershipId: string
  fullName: string | null
  email: string | null
  role: string
  salesCollected: number
  bookingsCreated: number
  daysPresent: number
  hoursWorked: number
  /** Rostered working days (up to yesterday) with no clock-in. See `getEmployeeAnalytics`. */
  daysAbsent: number
}

/**
 * Per-employee sales, bookings and attendance totals for [from, to] (inclusive
 * `YYYY-MM-DD` dates, interpreted in the tenant's timezone) — the analytics
 * sibling of getPerformanceSummary (lib/performance/data.ts), same aggregate-
 * then-join shape so a member with many rows in one source never inflates the
 * count from another. `salesCollected` is cash in minus cash out: payments
 * taken in the range, less refunds issued in the range, each refund charged to
 * the payment's original collector (a later refund never moves the money to
 * another cashier, and a refund in a later range shows as a negative there, like
 * the revenue reports). Sales and bookings hang off `payments.created_at` /
 * `bookings.created_at` (both timestamptz), so the range is converted to a UTC
 * instant window once and reused for both; attendance stays keyed on
 * `work_date`, already a plain date, like the performance dashboard.
 */
export async function getEmployeeAnalytics(ctx: ActiveContext, from: string, to: string) {
  // Defence in depth, matching the rest of lib/reports — the page redirects a
  // non-manager, but this reader refuses on its own account too.
  requireReportAccess(ctx)
  await requireEntitlement(ctx, 'reports.employees')

  // The absence count reads generated shifts, so make sure they exist (no cron).
  await ensureTenantRoster(ctx.tenant.id)

  const tz = ctx.tenant.timezone
  const rangeStart = zonedTimeToUtc(from, '00:00', tz)
  const rangeEnd = zonedTimeToUtc(addDays(to, 1), '00:00', tz)

  return withUser(ctx.user.id, async (tx) => {
    // Cash in = payments that reached the till: 'captured', plus 'refunded'
    // (a fully refunded payment did come in; its refund row takes it back out
    // below) — the same rule as cashMovements() in revenue-basis.ts. Pending
    // and failed tenders never reached the till.
    const paidAgg = tx
      .select({
        membershipId: payments.collectedBy,
        paid: sql<number>`coalesce(sum(${payments.amount}), 0)::float`.as('paid'),
      })
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, ctx.tenant.id),
          inArray(payments.status, ['captured', 'refunded']),
          gte(payments.createdAt, rangeStart),
          lt(payments.createdAt, rangeEnd),
        ),
      )
      .groupBy(payments.collectedBy)
      .as('paid_agg')

    // Cash out = refund rows, dated by the refund itself (as in cashMovements)
    // and charged to the ORIGINAL collector of the payment they reverse — not
    // whoever issued the refund, and not whoever is on shift when it happens.
    const refundedAgg = tx
      .select({
        membershipId: payments.collectedBy,
        refunded: sql<number>`coalesce(sum(${refunds.amount}), 0)::float`.as('refunded'),
      })
      .from(refunds)
      .innerJoin(payments, and(eq(payments.id, refunds.paymentId), eq(payments.tenantId, refunds.tenantId)))
      .where(
        and(
          eq(refunds.tenantId, ctx.tenant.id),
          gte(refunds.createdAt, rangeStart),
          lt(refunds.createdAt, rangeEnd),
        ),
      )
      .groupBy(payments.collectedBy)
      .as('refunded_agg')

    // Every booking the member created, any status — this counts staff
    // booking activity, not confirmed revenue (that's salesAgg above).
    const bookingsAgg = tx
      .select({
        membershipId: bookings.createdBy,
        bookingsCreated: sql<number>`count(*)::int`.as('bookings_created'),
      })
      .from(bookings)
      .where(
        and(
          eq(bookings.tenantId, ctx.tenant.id),
          gte(bookings.createdAt, rangeStart),
          lt(bookings.createdAt, rangeEnd),
        ),
      )
      .groupBy(bookings.createdBy)
      .as('bookings_agg')

    const attendanceAgg = tx
      .select({
        membershipId: attendance.membershipId,
        daysPresent: sql<number>`count(*) filter (where ${attendance.clockIn} is not null)::int`.as('days_present'),
        hoursWorked: sql<number>`coalesce(sum(extract(epoch from (${attendance.clockOut} - ${attendance.clockIn})) / 3600) filter (where ${attendance.clockIn} is not null and ${attendance.clockOut} is not null), 0)::float`.as(
          'hours_worked',
        ),
      })
      .from(attendance)
      .where(and(eq(attendance.tenantId, ctx.tenant.id), gte(attendance.workDate, from), lte(attendance.workDate, to)))
      .groupBy(attendance.membershipId)
      .as('attendance_agg')

    // Absent = a day the roster said "working" (a live, non-cancelled shift; a
    // weekly off or an unassigned day is never an absence) on which the employee
    // has no clock-in. Only days BEFORE today count — today is still in progress —
    // and only inside the report range. Reads the roster and attendance; changes neither.
    //
    // It counts stored shift rows, so it is only as complete as the roster is
    // generated. Recurring patterns are materialised ahead of time on demand
    // (ensureTenantRoster in lib/roster/ensure.ts: clock-ins and this report) rather
    // than only when a manager happens to open the roster page, so every working
    // day has its row before it passes. A day that was never rostered is "unassigned", not absent.
    // There is no leave/time-off record in the product yet: when there is, an
    // approved leave day must be excluded here alongside weekly offs.
    const lastAbsentDay = [to, addDays(todayInZone(tz), -1)].sort()[0]
    const absentAgg = tx
      .select({
        membershipId: shifts.membershipId,
        daysAbsent: sql<number>`count(distinct ${shifts.shiftDate})::int`.as('days_absent'),
      })
      .from(shifts)
      .where(
        and(
          eq(shifts.tenantId, ctx.tenant.id),
          eq(shifts.kind, 'work'),
          eq(shifts.status, 'scheduled'),
          gte(shifts.shiftDate, from),
          lte(shifts.shiftDate, lastAbsentDay),
          sql`not exists (
            select 1 from ${attendance} a
             where a.tenant_id = ${shifts.tenantId}
               and a.membership_id = ${shifts.membershipId}
               and a.work_date = ${shifts.shiftDate}
               and a.clock_in is not null
          )`,
        ),
      )
      .groupBy(shifts.membershipId)
      .as('absent_agg')

    const rows = await tx
      .select({
        membershipId: memberships.id,
        fullName: memberships.fullName,
        email: memberships.email,
        role: memberships.role,
        salesCollected: sql<number>`(coalesce(${paidAgg.paid}, 0) - coalesce(${refundedAgg.refunded}, 0))::float`,
        bookingsCreated: sql<number>`coalesce(${bookingsAgg.bookingsCreated}, 0)::int`,
        daysPresent: sql<number>`coalesce(${attendanceAgg.daysPresent}, 0)::int`,
        hoursWorked: sql<number>`coalesce(${attendanceAgg.hoursWorked}, 0)::float`,
        daysAbsent: sql<number>`coalesce(${absentAgg.daysAbsent}, 0)::int`,
      })
      .from(memberships)
      .leftJoin(paidAgg, eq(paidAgg.membershipId, memberships.id))
      .leftJoin(refundedAgg, eq(refundedAgg.membershipId, memberships.id))
      .leftJoin(bookingsAgg, eq(bookingsAgg.membershipId, memberships.id))
      .leftJoin(attendanceAgg, eq(attendanceAgg.membershipId, memberships.id))
      .leftJoin(absentAgg, eq(absentAgg.membershipId, memberships.id))
      .where(and(eq(memberships.tenantId, ctx.tenant.id), eq(memberships.status, 'active')))
      .orderBy(asc(memberships.role), asc(memberships.fullName))

    return rows as EmployeeAnalyticsRow[]
  })
}

function requireReportAccess(ctx: ActiveContext): void {
  if (!isManager(ctx.role)) {
    throw new ReportAccessError('Only owners and managers can view reports.')
  }
}
