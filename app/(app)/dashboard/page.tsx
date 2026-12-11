import Link from 'next/link'
import { ArrowRight, Boxes } from 'lucide-react'
import { getActiveContext } from '@/lib/tenant/context'
import { ROLE_LABELS, isManager } from '@/lib/auth/roles'
import { getOnboardingProgress } from '@/lib/onboarding/checklist'
import { OnboardingChecklist } from '@/components/onboarding/OnboardingChecklist'
import { hasEntitlement } from '@/lib/platform/entitlement-guard'
import { visibleNavGroups, type NavGroupId } from '@/lib/nav/tenant-nav'

/** Eyebrow, heading and one plain-language paragraph per sidebar section. */
const STEPS: Partial<Record<NavGroupId, { eyebrow: string; title: string; blurb: string }>> = {
  frontdesk: { eyebrow: 'Every day', title: 'Run the day', blurb: 'Bookings, sessions, orders and the kitchen — everything happening right now lives here. Start your shift on this list.' },
  catalog: { eyebrow: 'Set up once', title: 'Build your catalog', blurb: 'Add what customers can book or order, and what it costs. Changes show up on your booking page straight away.' },
  customers: { eyebrow: 'Grow', title: 'Look after your customers', blurb: 'Keep customer records, reward repeat visits with loyalty and memberships, and run offers.' },
  team: { eyebrow: 'People', title: 'Manage your team', blurb: 'Plan rosters, track attendance, hand out tasks and settle payslips for your staff.' },
  finance: { eyebrow: 'Money', title: 'Track the money', blurb: 'Invoices, income and expenses in one place, so the numbers are ready when you need them.' },
  reports: { eyebrow: 'Insight', title: 'Review sales and the shift', blurb: 'See sales, payroll and profit reports to understand what is working and where to improve.' },
  settings: { eyebrow: 'Configure', title: 'Configure your workspace', blurb: 'Business details, opening hours, payments, team access and billing.' },
}

export default async function DashboardPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null // layout already guards this
  const { tenant, role } = ctx

  // New-workspace setup (M16 #6). Derived from what the tenant has actually
  // configured, and renders nothing once every step is done — see
  // lib/onboarding/checklist.ts. Never blocks: the dashboard is fully usable
  // with the panel showing.
  const onboarding = await getOnboardingProgress(ctx)

  // Same inputs the sidebar filters with, so every card here is a page this
  // member can actually open.
  const enabledModules = (await hasEntitlement(ctx, 'module.expenses')) ? ['module.expenses'] : []
  const groups = visibleNavGroups({ role, industry: tenant.industry, enabledModules }).filter(
    (g) => g.id !== 'dashboard' && STEPS[g.id],
  )
  const jumpTo = groups.flatMap((g) => g.items).slice(0, 5)

  return (
    <div className="page-enter mx-auto max-w-6xl px-4 pb-12 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{ROLE_LABELS[role]} workspace</p>
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight sm:text-3xl">Welcome back, {tenant.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Pick up where you left off — everything is a click away.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/bookings"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
          >
            Open bookings <ArrowRight size={15} aria-hidden />
          </Link>
          {isManager(role) && (
            <Link
              href="/settings/resources"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold transition hover:bg-accent hover:text-primary"
            >
              <Boxes size={15} aria-hidden /> Manage resources
            </Link>
          )}
        </div>
      </header>

      <OnboardingChecklist progress={onboarding} />

      {jumpTo.length > 0 && (
        <section aria-label="Quick links" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {jumpTo.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                className="panel-lift group flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5 text-sm font-semibold"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                  <Icon size={17} aria-hidden />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}
        </section>
      )}

      <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => {
          const step = STEPS[group.id]!
          return (
            <article key={group.id} className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{step.eyebrow}</p>
              <h2 className="mt-1 text-lg font-bold tracking-tight">{step.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.blurb}</p>
              <ul className="mt-4 flex flex-1 flex-col gap-1 border-t border-border pt-3">
                {group.items.map((item) => {
                  const Icon = item.icon
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-medium transition hover:bg-accent hover:text-primary"
                      >
                        <Icon size={15} className="shrink-0 text-primary" aria-hidden />
                        <span className="truncate">{item.label}</span>
                        <ArrowRight size={13} aria-hidden className="ml-auto opacity-0 transition group-hover:opacity-100" />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </article>
          )
        })}
      </div>
    </div>
  )
}
