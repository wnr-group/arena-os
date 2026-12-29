import { BadgeIndianRupee, Layers, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import type { PublicPlan } from '@/lib/platform/plans/public'
import type { PublicAddon } from '@/lib/platform/plans/addons'
import type { PublicGroup } from '@/lib/platform/plans/comparison-layout'
import { AddOnsSection } from './AddOnsSection'
import { PlanComparisonTable } from './PlanComparisonTable'
import { Reveal } from '../ui/Reveal'

/**
 * The public pricing section: a heading and ONE comparison table — plans across
 * the top, the feature categories an administrator configured as expandable
 * headings, a tick per plan that includes each feature. The add-on packs stay
 * underneath. What each plan includes comes from its resolved entitlements; the
 * categories (`groups`) only decide how they are presented.
 */

const VALUE_PILLS = [
  { icon: Layers, label: 'Zero Per-Station Tax', tone: 'text-primary' },
  { icon: BadgeIndianRupee, label: '0% Commission Bookings', tone: 'text-mint' },
  { icon: Sparkles, label: 'All Features Included', tone: 'text-primary' },
]

export function PricingSection({ plans, addons = [], groups = [] }: { plans: PublicPlan[]; addons?: PublicAddon[]; groups?: PublicGroup[] }) {
  const popularId = plans.find((p) => p.isPopular)?.id ?? plans.find((p) => p.name.toLowerCase() === 'pro')?.id ?? (plans.length === 3 ? plans[1].id : null)

  const maxSaving = Math.max(
    0,
    ...plans.map((p) => {
      const m = Number(p.monthlyPrice) * 12
      return m > 0 ? Math.round((1 - Number(p.annualPrice) / m) * 100) : 0
    }),
  )

  return (
    <section id="pricing" className="relative scroll-mt-16 overflow-hidden border-t border-border-strong bg-muted py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-8 max-w-5xl text-center">
          <Reveal>
            <span className="inline-flex items-center rounded-full border border-primary/30 bg-accent px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-widest text-primary shadow-xs">
              Transparent Pricing
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h2 className="mt-5 text-2xl font-extrabold leading-[1.18] tracking-tight text-foreground sm:text-3xl lg:text-[34px] xl:text-[36px]">
              Simple plans that <span className="mk-gradient-text">pay for themselves</span> in 7 days
            </h2>
          </Reveal>
          <Reveal delay={160}>
            <p className="mt-4 text-xs font-medium leading-relaxed text-muted-foreground sm:text-sm">
              All prices per branch / month (excl. 18% GST) &middot; Zero setup fees &middot; No credit card required &middot; 14-day
              full-access free trial
            </p>
          </Reveal>
        </div>

        <Reveal delay={200}>
          <div className="mb-10 flex flex-wrap items-center justify-center gap-3">
            {VALUE_PILLS.map(({ icon: Icon, label, tone }) => (
              <span key={label} className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-card px-4 py-2 text-xs font-medium text-muted-foreground">
                <Icon size={14} aria-hidden className={cn('shrink-0', tone)} />
                {label}
              </span>
            ))}
          </div>
        </Reveal>

        {plans.length === 0 ? (
          <Reveal>
            <div className="mx-auto mt-12 max-w-md rounded-2xl border border-border-strong bg-card p-8 text-center shadow-sm">
              <p className="font-semibold">Plans are being finalised.</p>
              <p className="mt-1 text-sm text-muted-foreground">Create your workspace and pick a plan when you&apos;re ready.</p>
            </div>
          </Reveal>
        ) : (
          <Reveal>
            <PlanComparisonTable plans={plans} groups={groups} popularId={popularId} maxSaving={maxSaving} />
          </Reveal>
        )}

        {plans.length > 0 && <AddOnsSection addons={addons} plans={plans} />}
      </div>
    </section>
  )
}
