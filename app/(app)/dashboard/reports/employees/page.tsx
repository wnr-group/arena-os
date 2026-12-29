import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { requireFeaturePage } from '@/lib/platform/entitlement-guard'
import { isManager, ROLE_LABELS, type MemberRole } from '@/lib/auth/roles'
import { getEmployeeAnalytics } from '@/lib/reports/employees'
import { formatMoney } from '@/lib/format'
import { todayInZone } from '@/lib/booking/time'
import { resolveDateRange } from '@/lib/reports/date-range'
import { DateRangeFilter } from '@/components/reports/DateRangeFilter'

type Search = { from?: string; to?: string }

export default async function EmployeeReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  // Presentation only — getEmployeeAnalytics() is read-only and tenant-scoped
  // by RLS regardless; this just keeps the page off non-managers' nav.
  if (!isManager(ctx.role)) redirect('/dashboard')
  await requireFeaturePage(ctx, 'reports.employees')

  const tz = ctx.tenant.timezone
  const sp = await searchParams
  const today = todayInZone(tz)
  const { start: from, end: to } = resolveDateRange({ start: sp.from, end: sp.to }, { timeZone: tz })

  const rows = await getEmployeeAnalytics(ctx, from, to)

  return (
    <div className="px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Employee Analytics"
        description={<>See who&rsquo;s billing the most, who&rsquo;s taking the bookings, and attendance at a glance for {ctx.tenant.name}.</>}
      />

      <DateRangeFilter basePath="/dashboard/reports/employees" from={from} to={to} today={today} />

      <p className="mt-4 text-sm text-muted-foreground">
        Days Absent counts rostered working days before today with no clock-in; weekly offs, cancelled shifts and unassigned days are never counted.
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Sales Collected is cash taken in the period minus refunds given in the period. A refund is always deducted
        from the cashier who originally collected the payment, even if someone else issued it or it happens later.
      </p>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
        <table className="w-full text-left text-base">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              <th className="px-4 py-3 font-semibold">Employee</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold text-right">Sales Collected</th>
              <th className="px-4 py-3 font-semibold text-right">Bookings Created</th>
              <th className="px-4 py-3 font-semibold text-right">Days Present</th>
              <th className="px-4 py-3 font-semibold text-right">Days Absent</th>
              <th className="px-4 py-3 font-semibold text-right">Hours Worked</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-base text-muted-foreground">
                  No active employees.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.membershipId} className="border-b border-border last:border-0">
                <td className="px-4 py-3">
                  <div className="font-medium text-foreground">{r.fullName || r.email || 'Unnamed'}</div>
                  {r.fullName && r.email && <div className="text-sm text-muted-foreground">{r.email}</div>}
                </td>
                <td className="px-4 py-3 text-muted-foreground">{ROLE_LABELS[r.role as MemberRole]}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {formatMoney(r.salesCollected, ctx.tenant.currency)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{r.bookingsCreated}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.daysPresent}</td>
                <td className={`px-4 py-3 text-right tabular-nums ${r.daysAbsent > 0 ? 'font-medium text-destructive' : ''}`}>{r.daysAbsent}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.hoursWorked.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
