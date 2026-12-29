import Link from 'next/link'
import { ArrowRight, Boxes } from 'lucide-react'
import { getActiveContext } from '@/lib/tenant/context'
import { ROLE_LABELS, isManager } from '@/lib/auth/roles'
import { getOnboardingProgress } from '@/lib/onboarding/checklist'
import { OnboardingChecklist } from '@/components/onboarding/OnboardingChecklist'
import { PERIODS, type Period } from '@/lib/dashboard/overview'
import { getEnabledNavModules } from '@/lib/nav/enabled-modules'
import { getOverviewPlan } from '@/lib/dashboard/plan'
import { OverviewWidgets, PeriodTabs } from '@/components/dashboard/OverviewWidgets'

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null // layout already guards this
  const sp = await searchParams
  const period: Period = PERIODS.find((p) => String(p) === sp.range) ?? 7
  const { tenant, role } = ctx

  // New-workspace setup (M16 #6). Derived from what the tenant has actually
  // configured, and renders nothing once every step is done — see
  // lib/onboarding/checklist.ts. Never blocks: the dashboard is fully usable
  // with the panel showing.
  const onboarding = await getOnboardingProgress(ctx)

  // Plan modules gate which "needs attention" items are worth showing.
  const enabledModules = await getEnabledNavModules(ctx)

  // Which widgets this plan and role show, and so what data to load.
  const plan = await getOverviewPlan(ctx)

  return (
    <div className="page-enter px-4 pb-12 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{ROLE_LABELS[role]} workspace</p>
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight sm:text-3xl">Welcome back, {tenant.name}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/bookings"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
          >
            Open bookings <ArrowRight size={15} aria-hidden />
          </Link>
          {isManager(role) && (
            <Link
              href="/dashboard/settings/resources"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold transition hover:bg-accent hover:text-primary"
            >
              <Boxes size={15} aria-hidden /> Manage resources
            </Link>
          )}
        </div>
      </header>

      <OnboardingChecklist progress={onboarding} />

      {plan.usesPeriod && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-muted-foreground">Performance</h2>
          <PeriodTabs period={period} />
        </div>
      )}
      <OverviewWidgets ctx={ctx} enabledModules={enabledModules} period={period} plan={plan} />
    </div>
  )
}
