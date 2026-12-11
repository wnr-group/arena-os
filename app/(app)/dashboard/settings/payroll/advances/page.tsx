import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { hasEntitlement } from '@/lib/platform/entitlement-guard'
import { isOwner } from '@/lib/auth/roles'
import { Pager } from '@/components/reports/Pager'
import { listAdvances } from '@/lib/payroll/advances'
import { listActiveMembers } from '@/lib/memberships/data'
import { AdvancesManager } from '@/components/settings/AdvancesManager'

export default async function AdvancesSettingsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  // Presentation only — recordAdvance()/deleteAdvance() call requireOwner()
  // themselves, and the employee_advances_owner_rw RLS policy is owner-only
  // on top of that, for both read and write.
  if (!isOwner(ctx.role)) redirect('/dashboard')
  // Plan gate (M16 #2). PRESENTATION ONLY — the readers below and every
  // action in this module call requireEntitlement() themselves and throw.
  // This only turns that refusal into a redirect instead of an error page.
  if (!(await hasEntitlement(ctx, 'module.payroll'))) redirect('/dashboard')

  const { page: pageParam } = await searchParams
  const [{ rows: advances, stats, ...paging }, staff] = await Promise.all([
    listAdvances(ctx, { page: Number(pageParam) || 1 }),
    listActiveMembers(ctx),
  ])

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Advances & Loans"
        description="Record money given to an employee in advance and how it will be paid back. Each payroll run takes out one instalment until it is fully repaid. Only the owner can see this page."
      />
      <AdvancesManager
        advances={advances}
        stats={stats}
        pager={
          <Pager
            info={paging}
            label="Advances"
            hrefFor={(n) => (n > 1 ? `/dashboard/settings/payroll/advances?page=${n}` : '/dashboard/settings/payroll/advances')}
          />
        }
        staff={staff.map((s) => ({ id: s.id, fullName: s.fullName, email: s.email }))}
        currency={ctx.tenant.currency}
      />
    </div>
  )
}
