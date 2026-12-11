import Link from 'next/link'
import { PageHeader } from '@/components/ui/PageHeader'
import { redirect } from 'next/navigation'
import { Info, TrendingDown, TrendingUp } from 'lucide-react'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { hasEntitlement } from '@/lib/platform/entitlement-guard'
import { getPnlReport, pnlCsvRows } from '@/lib/reports/pnl'
import { resolveDateRange } from '@/lib/reports/date-range'
import { formatMoney } from '@/lib/format'
import { todayInZone } from '@/lib/booking/time'
import { DateRangeFilter } from '@/components/reports/DateRangeFilter'
import { OpeningBalanceCard } from '@/components/reports/OpeningBalanceCard'
import { ExportCsvButton, type CsvColumn } from '@/components/reports/ExportCsvButton'
import { cn } from '@/lib/utils/cn'

type Search = { from?: string; to?: string }

/**
 * Profit & Loss (AROS-86) — revenue + other income − expenses − payroll.
 *
 * The opening balance (M40) is shown above the statement as a reference only;
 * it is never part of the net.
 *
 * Same shape as its siblings (/reports, /reports/sales): a server component
 * that resolves context, enforces authorization, and loads the report, with
 * the shared date filter and CSV button as the only client pieces.
 *
 * Authorization is enforced HERE and again inside getPnlReport(), which throws
 * ReportAccessError for a non-manager. The nav entry is convenience, never a
 * guard — a cashier who types the URL is redirected, and one who somehow
 * reached the reader would be refused by it.
 */
export default async function PnlReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null // the layout already guards a missing session
  if (!isManager(ctx.role)) redirect('/dashboard')
  // Plan gate (M16 #2). PRESENTATION ONLY — getPnlReport() calls
  // requireEntitlement() itself and throws. This only turns that refusal into
  // a redirect instead of an error page.
  if (!(await hasEntitlement(ctx, 'module.reports'))) redirect('/dashboard')

  const tz = ctx.tenant.timezone
  const currency = ctx.tenant.currency
  const sp = await searchParams
  const today = todayInZone(tz)
  const range = resolveDateRange({ start: sp.from, end: sp.to }, { timeZone: tz })

  const report = await getPnlReport(ctx, range)
  // Editing the balance and linking to the income ledger ride the module.expenses
  // toggle (presentation only — saveOpeningBalance() re-checks it).
  const hasLedgers = await hasEntitlement(ctx, 'module.expenses')
  const money = (n: number) => formatMoney(n, currency)
  const profitable = report.netProfit >= 0

  // Exports exactly the figures rendered below — pnlCsvRows() projects the very
  // report object this page renders, so the file cannot disagree with the
  // screen. Expense and payroll rows are negative, so the four lines sum to net.
  // The opening balance, when set, is a trailing reference row outside that sum.
  const csvRows = pnlCsvRows(report)
  const csvCols: CsvColumn<(typeof csvRows)[number]>[] = [
    { key: 'label', label: 'Line' },
    { key: 'amount', label: 'Amount' },
    { key: 'detail', label: 'Detail' },
  ]

  const maxCategory = Math.max(...report.expenses.byCategory.map((c) => c.amount), 0)

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <PageHeader title="Profit & Loss"
        description={`A simple view of what ${ctx.tenant.name} earned and spent over the period you choose — revenue, expenses and payroll, leaving your profit.`}
      />
        </div>
        <ExportCsvButton
          rows={csvRows}
          columns={csvCols}
          filename={`pnl-${range.start}-to-${range.end}.csv`}
        />
      </div>

      <DateRangeFilter basePath="/dashboard/reports/pnl" from={range.start} to={range.end} today={today} />

      {/* ── opening balance: context, deliberately NOT part of the stack below ── */}
      <OpeningBalanceCard
        amount={report.openingBalance?.amount ?? null}
        asOf={report.openingBalance?.asOf ?? null}
        currency={currency}
        timeZone={tz}
        canEdit={hasLedgers}
      />

      {/* ── the statement ───────────────────────────────────────────────── */}
      <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
        <Line
          label="Revenue"
          hint={`${report.revenue.invoiceCount} invoice${report.revenue.invoiceCount === 1 ? '' : 's'} issued or paid`}
          value={money(report.revenue.net)}
          positive
        />
        <Line
          label="Other income"
          badge="Non-sale"
          hint={
            report.otherIncome.count === 0
              ? 'No other income in this period'
              : `${report.otherIncome.count} entr${report.otherIncome.count === 1 ? 'y' : 'ies'} · investment, interest, refunds`
          }
          value={`+ ${money(report.otherIncome.total)}`}
          positive
          tinted
          href={hasLedgers ? '/dashboard/income' : undefined}
        />
        <Line
          label="Expenses"
          hint={`${report.expenses.count} expense${report.expenses.count === 1 ? '' : 's'} recorded`}
          value={`− ${money(report.expenses.total)}`}
          negative
        />
        <Line
          label="Payroll"
          hint={
            report.payroll.payslipCount === 0
              ? 'No payslips in this period'
              : `${report.payroll.payslipCount} payslip${report.payroll.payslipCount === 1 ? '' : 's'} · ${formatPeriods(report.payroll.periods)}`
          }
          value={`− ${money(report.payroll.total)}`}
          negative
        />

        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 border-t-2 border-border px-4 py-4',
            profitable ? 'bg-emerald-500/5' : 'bg-destructive/5',
          )}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            {profitable ? (
              <TrendingUp size={18} className="text-emerald-600" aria-hidden />
            ) : (
              <TrendingDown size={18} className="text-destructive" aria-hidden />
            )}
            Net {profitable ? 'profit' : 'loss'}
          </span>
          <span
            className={cn(
              'text-2xl font-semibold tabular-nums',
              profitable ? 'text-emerald-600' : 'text-destructive',
            )}
          >
            {money(report.netProfit)}
          </span>
        </div>
      </section>

      {/* The payroll line is month-grained; saying so is the difference between
          a figure a manager can trust and one they later find surprising. */}
      {report.payroll.isApproximate && report.payroll.total > 0 && (
        <p className="mt-3 flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            Payslips are issued per calendar month, so the payroll line covers all of{' '}
            {formatPeriods(report.payroll.periods)} — wider than the dates you picked. For a
            like-for-like figure, choose a range of whole months.
          </span>
        </p>
      )}

      {/* The revenue half of the profit is a snapshot while the two lines it is
          reduced by are live, so a stale snapshot shows up as profit that is
          too LOW. Warned about only when the snapshot actually predates the end
          of the chosen range — that is when it can be missing whole days of
          income, rather than just the last few minutes of today. */}
      {/* ── expense breakdown ───────────────────────────────────────────── */}
      <section className="mt-6 rounded-xl border border-border bg-card">
        <h2 className="flex items-center justify-between border-b border-border px-4 py-3 text-sm font-semibold">
          Expenses by category
          {report.expenses.byCategory.length > 0 && (
            <span className="text-xs font-normal text-muted-foreground">
              {money(report.expenses.total)} total
            </span>
          )}
        </h2>

        {report.expenses.byCategory.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            No expenses recorded between {range.start} and {range.end}.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {report.expenses.byCategory.map((c) => {
              const share = report.expenses.total > 0 ? (c.amount / report.expenses.total) * 100 : 0
              return (
                <li key={c.categoryId} className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{c.categoryName}</span>
                    <span className="text-sm tabular-nums">
                      {money(c.amount)}{' '}
                      <span className="text-xs text-muted-foreground">
                        ({share.toFixed(1)}% · {c.expenseCount})
                      </span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${maxCategory > 0 ? (c.amount / maxCategory) * 100 : 0}%` }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <p className="mt-4 text-xs text-muted-foreground">
        Revenue counts money actually taken — captured payments, dated by when they were
        received, so a booking played on a future date counts in the period it was paid for, and
        a bill nobody has settled counts for nothing. Other income is money received that isn&apos;t a sale
        (dated by when it was received) and is not part of Revenue. Revenue, other income, expenses
        and payroll are all read live. Expenses are dated by when they were spent. The opening
        balance above is a reference snapshot and is not included in Net profit. All figures are for {ctx.tenant.name}{' '}
        only.
      </p>
    </div>
  )
}

function Line({
  label,
  hint,
  value,
  negative,
  positive,
  tinted,
  badge,
  href,
}: {
  label: string
  hint: string
  value: string
  negative?: boolean
  /** Cash in — green. */
  positive?: boolean
  /** A lighter tint, so a non-sale line never reads as sales performance. */
  tinted?: boolean
  badge?: string
  /** Where to manage the entries behind this line. */
  href?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5',
        tinted && 'bg-emerald-500/5',
      )}
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {label}
          {badge && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              {badge}
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {hint}
          {href && (
            <>
              {' · '}
              <Link href={href} className="font-medium text-primary hover:underline">
                Manage
              </Link>
            </>
          )}
        </p>
      </div>
      <span
        className={cn(
          'text-lg tabular-nums',
          negative && 'text-destructive',
          positive && 'font-medium text-emerald-600',
          !negative && !positive && 'font-medium',
        )}
      >
        {value}
      </span>
    </div>
  )
}

/** '2026-03', '2026-04' → 'Mar 2026 – Apr 2026' (or just the one month). */
function formatPeriods(periods: string[]): string {
  if (periods.length === 0) return '—'
  const first = formatPeriod(periods[0])
  if (periods.length === 1) return first
  return `${first} – ${formatPeriod(periods[periods.length - 1])}`
}

function formatPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number)
  // UTC throughout — a calendar month has no timezone of its own, the same
  // reasoning lib/format.ts:formatPayrollPeriod uses.
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
