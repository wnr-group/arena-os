import Link from 'next/link'
import { PageHeader } from '@/components/ui/PageHeader'
import { FileText } from 'lucide-react'
import { getActiveContext } from '@/lib/tenant/context'
import { Pager } from '@/components/reports/Pager'
import { listMyPayslips } from '@/lib/payroll/payslips'
import { formatMoney, formatPayrollPeriod } from '@/lib/format'

export default async function MyPayslipsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  // NO plan gate. Self-service payslips survive a downgrade: they are the
  // employee's own already-issued records, and the employee is not the party
  // that changed the plan — see listMyPayslips() in lib/payroll/payslips.ts.
  // Generating payroll is still gated; reading what was generated is not.

  // RLS (payslips_self_select, migration 0030) already scopes this to the
  // caller's own membership_id — the explicit filter in listMyPayslips is
  // belt-and-suspenders, not the security boundary.
  const { page: pageParam } = await searchParams
  const { rows, ...paging } = await listMyPayslips(ctx, { page: Number(pageParam) || 1 })
  const money = (n: string) => formatMoney(Number(n), ctx.tenant.currency)

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="My Payslips"
        description={<>Payslips generated for you by a payroll run, most recent first.</>}
      />

      <div className="mt-6 overflow-hidden rounded-xl border border-border">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-base">
            <thead className="bg-muted/40 text-sm text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Period</th>
                <th className="px-4 py-3 text-right font-medium">Attendance</th>
                <th className="px-4 py-3 text-right font-medium">Net Pay</th>
                <th className="px-4 py-3 text-right font-medium">Payslip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    No payslips yet. They appear here once a payroll run covers you.
                  </td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.id} className="transition hover:bg-muted/20">
                  <td className="px-4 py-3 font-medium">{formatPayrollPeriod(row.period)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                    {row.daysPresent}/{row.daysInPeriod}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {money(row.netPay)}
                    {Number(row.tipPayout) > 0 && (
                      <span className="block text-xs font-normal text-muted-foreground">+ {money(row.tipPayout)} tips</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/dashboard/payslips/${row.id}`}
                      className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                    >
                      <FileText size={14} /> View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager info={paging} label="Payslips" hrefFor={(n) => (n > 1 ? `/dashboard/payslips?page=${n}` : '/dashboard/payslips')} />
      </div>
    </div>
  )
}
