/**
 * Every report page and the plan feature that unlocks it — the one place that
 * pairs a route with its entitlement key.
 *
 * The sidebar/tab strip (lib/nav/tenant-nav.ts), the page gates and the readers
 * all take their key from here, and the plan editor lists the same keys from the
 * feature registry (scripts/test-plan-tiers.ts fails if the two drift apart).
 * A new report is one row here, one feature in the registry, and a gate on its
 * page and reader — nothing in the plan system itself changes.
 *
 * Pure data, no `server-only`.
 */

export type ReportPage = {
  /** Entitlement key; also the registry's feature key. */
  key: string
  href: string
  label: string
}

export const REPORT_PAGES: readonly ReportPage[] = [
  { key: 'reports.revenue_bookings', href: '/dashboard/reports', label: 'Revenue & bookings' },
  { key: 'reports.food_memberships', href: '/dashboard/reports/sales', label: 'Food & memberships' },
  { key: 'reports.restaurant', href: '/dashboard/reports/restaurant', label: 'Restaurant' },
  { key: 'reports.profit_loss', href: '/dashboard/reports/pnl', label: 'Profit & loss' },
  { key: 'reports.employees', href: '/dashboard/reports/employees', label: 'Employees' },
  { key: 'reports.payroll_cost', href: '/dashboard/reports/payroll', label: 'Payroll cost' },
  { key: 'reports.events', href: '/dashboard/reports/events', label: 'Events' },
]

export const REPORT_KEYS: readonly string[] = REPORT_PAGES.map((r) => r.key)
