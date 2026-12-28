import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { getSessionOverridesReport } from '@/lib/reports/session-overrides'
import { resolveDateRange } from '@/lib/reports/date-range'
import { neutralizeFormula } from '@/lib/reports/csv'
import { formatMoney } from '@/lib/format'
import { todayInZone } from '@/lib/booking/time'
import { DateRangeFilter } from '@/components/reports/DateRangeFilter'
import { ExportCsvButton, type CsvColumn } from '@/components/reports/ExportCsvButton'

type Search = { from?: string; to?: string }

/**
 * Price overrides (M45 #4): every manual session charge, who set it and why.
 * Owner/manager only — enforced here and in getSessionOverridesReport(); the
 * tab is convenience. Cashiers can still use the override on the bill screen.
 */
export default async function PriceOverridesReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role)) redirect('/dashboard')

  const tz = ctx.tenant.timezone
  const sp = await searchParams
  const today = todayInZone(tz)
  const range = resolveDateRange({ start: sp.from, end: sp.to }, { timeZone: tz })
  const r = await getSessionOverridesReport(ctx, { range })
  const money = (n: number) => formatMoney(n, ctx.tenant.currency)
  const signed = (n: number) => (n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : money(0))

  // Staff type the reason, so the export defuses a leading = + - @ before a spreadsheet can run it.
  const exportRows = r.rows.map((row) => ({
    ...row,
    reason: neutralizeFormula(row.reason) ?? '',
    overriddenBy: neutralizeFormula(row.overriddenBy) ?? '',
  }))
  const cols: CsvColumn<(typeof exportRows)[number]>[] = [
    { key: 'date', label: 'Date' },
    { key: 'invoiceNumber', label: 'Invoice' },
    { key: 'bookingNumber', label: 'Booking' },
    { key: 'overriddenBy', label: 'Overridden by' },
    { key: 'computed', label: 'App price' },
    { key: 'billed', label: 'Billed price' },
    { key: 'difference', label: 'Difference' },
    { key: 'reason', label: 'Reason' },
    { key: 'voided', label: 'Voided' },
  ]

  return (
    <div className="px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        title="Price overrides"
        description="Session charges staff changed at billing, against the app's own price. Revenue and profit & loss already use the billed amount."
      />

      <DateRangeFilter basePath="/dashboard/reports/price-overrides" from={range.start} to={range.end} today={today} />

      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Overridden bills" value={String(r.totals.count)} hint="Voided bills not counted" />
        <Stat label="Increases" value={signed(r.totals.increases)} hint={`${r.totals.increaseCount} bills charged more`} />
        <Stat label="Decreases" value={signed(r.totals.decreases)} hint={`${r.totals.decreaseCount} bills charged less`} />
        <Stat label="Net change" value={signed(r.totals.net)} hint="Billed minus app price, before tax" />
      </div>

      <section className="mt-6 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-muted-foreground">Overrides</h2>
          {r.rows.length > 0 && (
            <ExportCsvButton rows={exportRows} columns={cols} filename={`price-overrides-${range.start}_${range.end}.csv`} />
          )}
        </div>
        <div className="overflow-x-auto">
          {r.rows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No price overrides between {range.start} and {range.end}.
            </p>
          ) : (
            <table className="w-full min-w-[760px] text-left text-base">
              <thead>
                <tr className="border-b border-border text-sm text-muted-foreground">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Booking</th>
                  <th className="px-4 py-3 font-semibold">By</th>
                  <th className="px-4 py-3 text-right font-semibold">App price</th>
                  <th className="px-4 py-3 text-right font-semibold">Billed</th>
                  <th className="px-4 py-3 text-right font-semibold">Difference</th>
                  <th className="px-4 py-3 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.auditId} className="border-b border-border align-top last:border-0">
                    <td className="px-4 py-3 tabular-nums">{row.date}</td>
                    <td className="px-4 py-3">
                      {row.bookingId ? (
                        <Link href={`/dashboard/pos/${row.bookingId}`} className="font-medium underline-offset-2 hover:underline">
                          {row.bookingNumber ?? 'Booking'}
                        </Link>
                      ) : (
                        '—'
                      )}
                      <div className="text-xs text-muted-foreground">
                        {row.invoiceNumber}
                        {row.voided && <span className="ml-1 rounded bg-muted px-1 py-0.5">Voided</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">{row.overriddenBy}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(row.computed)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(row.billed)}</td>
                    <td className={`px-4 py-3 text-right font-medium tabular-nums ${row.voided ? 'text-muted-foreground' : ''}`}>
                      {signed(row.difference)}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-muted-foreground">{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</p>
    </div>
  )
}
