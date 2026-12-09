import Link from 'next/link'
import { ArrowRight, CalendarDays, Boxes, Check, Clock, Sparkles } from 'lucide-react'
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
    <div className="page-enter pb-12">
      {/* Hero — deep wine panel, copy on the left, quick-jump card on the right */}
      <section className="relative overflow-hidden bg-[linear-gradient(135deg,#3a0f1c_0%,#6f1a34_55%,#2a1015_100%)] text-white">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/5 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[1.1fr_1fr] lg:px-8">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              <Sparkles size={12} aria-hidden /> {ROLE_LABELS[role]} workspace
            </span>
            <h1 className="mt-5 text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
              Welcome back to {tenant.name}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
              Follow your day from the first booking to the last bill. Every step below links straight to the page you need.
            </p>
            <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm">
              <Clock size={14} aria-hidden /> Everything is one click away
            </span>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/bookings"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#3a0f1c] shadow-sm transition hover:bg-white/90"
              >
                Open bookings <ArrowRight size={15} aria-hidden />
              </Link>
              {isManager(role) && (
                <Link
                  href="/settings/resources"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-5 py-3 text-sm font-semibold transition hover:bg-white/10"
                >
                  <Boxes size={15} aria-hidden /> Manage resources
                </Link>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-card p-5 text-foreground shadow-2xl">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <CalendarDays size={15} className="text-primary" aria-hidden /> Jump straight to
            </p>
            <ul className="mt-3 space-y-1.5">
              {jumpTo.map((item) => {
                const Icon = item.icon
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="group flex items-center gap-3 rounded-lg bg-muted/60 px-3 py-2.5 text-sm font-medium transition hover:bg-accent hover:text-primary"
                    >
                      <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                        <Icon size={14} aria-hidden />
                      </span>
                      {item.label}
                      <ArrowRight size={14} aria-hidden className="ml-auto opacity-0 transition group-hover:opacity-100" />
                    </Link>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">Pages shown are the ones your role can open.</p>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <OnboardingChecklist progress={onboarding} />

        {/* Step by step */}
        <div className="mt-14 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">From setup to close</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight">Your day, step by step</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
            The sections follow how a day actually runs. Open any page to carry on from there.
          </p>
        </div>

        <div className="mt-8 space-y-6">
          {groups.map((group, i) => {
            const step = STEPS[group.id]!
            return (
              <article key={group.id} className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
                <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.4fr_1fr]">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="flex size-11 items-center justify-center rounded-xl bg-accent text-base font-bold tabular-nums text-primary">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{step.eyebrow}</span>
                    </div>
                    <h3 className="mt-4 text-2xl font-bold tracking-tight">{step.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">{step.blurb}</p>
                  </div>
                  <ul className="space-y-2.5 self-center">
                    {group.items.slice(0, 4).map((item) => (
                      <li key={item.href}>
                        <Link href={item.href} className="group flex items-center gap-2.5 text-sm font-medium transition hover:text-primary">
                          <Check size={16} className="shrink-0 text-primary" aria-hidden />
                          {item.label}
                          <ArrowRight size={13} aria-hidden className="opacity-0 transition group-hover:opacity-100" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-border bg-accent/50 px-6 py-4 sm:px-8">
                  {group.items.map((item) => {
                    const Icon = item.icon
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="panel-lift inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium"
                      >
                        <Icon size={14} className="text-primary" aria-hidden />
                        {item.label}
                      </Link>
                    )
                  })}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}
