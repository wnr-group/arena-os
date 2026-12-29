'use client'

import { featureLabel, RETIRED_FEATURE_KEYS } from '@/lib/platform/features/registry'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BadgeIndianRupee, ChevronLeft, ChevronRight, Layers, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import type { PublicPlan, PublicEntitlementValue } from '@/lib/platform/plans/public'
import type { PublicAddon } from '@/lib/platform/plans/addons'
import { PlanCardButton, PlanPricingCard } from '@/components/plans/PlanPricingCard'
import { PlanDetailsDialog } from '@/components/plans/PlanDetailsDialog'
import { AddOnsSection } from './AddOnsSection'
import { Reveal } from '../ui/Reveal'

const LIMITS: [string, string][] = [
  ['max_branches', 'branches'],
  ['max_staff', 'staff accounts'],
  ['max_resources', 'bookable resources'],
]

const MODULES: Record<string, string> = {
  'module.payroll': 'Payroll & payslips',
  'module.expenses': 'Expenses',
  'module.events': 'Tournaments & events',
}

/**
 * Keys that still exist on older plan rows but no longer gate anything. Reports
 * are open to every plan, so a stale `module.reports: false` must not render as
 * a missing feature on the pricing cards.
 */
const RETIRED_KEYS: ReadonlySet<string> = RETIRED_FEATURE_KEYS

/** A plan's entitlements as display rows. Unknown keys are shown, not dropped. */
function featureRows(ent: Record<string, PublicEntitlementValue>) {
  const rows: { label: string; on: boolean }[] = []
  for (const [key, noun] of LIMITS) {
    if (!(key in ent)) continue
    const v = ent[key]
    rows.push({ label: v === null ? `Unlimited ${noun}` : `Up to ${v} ${noun}`, on: true })
  }
  for (const [key, value] of Object.entries(ent)) {
    if (RETIRED_KEYS.has(key)) continue
    if (!key.startsWith('module.') && !(key in MODULES)) continue
    if (typeof value !== 'boolean') continue
    rows.push({ label: MODULES[key] ?? featureLabel(key), on: value })
  }
  return rows
}

/** Cards show this many points; a longer list continues in the details dialog. */
const MAX_CARD_POINTS = 5
/** About two lines of card description; a longer one is cut and read in full in the dialog. */
const DESCRIPTION_CHARS = 85

const VALUE_PILLS = [
  { icon: Layers, label: 'Zero Per-Station Tax', tone: 'text-primary' },
  { icon: BadgeIndianRupee, label: '0% Commission Bookings', tone: 'text-mint' },
  { icon: Sparkles, label: 'All Features Included', tone: 'text-primary' },
]

export function PricingSection({ plans, addons = [] }: { plans: PublicPlan[]; addons?: PublicAddon[] }) {
  const [annual, setAnnual] = useState(false)

  // Four cards fill the row; any further plans scroll sideways, with prev/next buttons under the cards.
  const scroller = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)
  const syncArrows = useCallback(() => {
    const el = scroller.current
    if (!el) return
    setCanLeft(el.scrollLeft > 4)
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [])
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    syncArrows()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncArrows)
    ro?.observe(el)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    return () => ro?.disconnect()
  }, [syncArrows, plans.length])
  const scrollByCard = (dir: -1 | 1) => {
    const el = scroller.current
    if (!el) return
    const card = el.querySelector<HTMLElement>('[data-plan-card]')
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 280) + 20), behavior: 'smooth' })
  }

  const popularId =
    plans.find((p) => p.name.toLowerCase() === 'pro')?.id ?? (plans.length === 3 ? plans[1].id : null)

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

          {plans.length > 0 && (
            <Reveal delay={220}>
              <div
                role="group"
                aria-label="Billing period"
                className="mt-7 inline-flex items-center rounded-full border border-primary/25 bg-card p-1 shadow-sm"
              >
                {[
                  { label: 'Monthly', value: false },
                  { label: 'Annual', value: true },
                ].map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    aria-pressed={annual === o.value}
                    onClick={() => setAnnual(o.value)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-2 rounded-full px-5 py-2 text-xs font-bold transition-all duration-200 sm:text-[13px]',
                      annual === o.value ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {o.label}
                    {o.value && maxSaving > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase leading-none tracking-wider',
                          annual ? 'bg-white/20 text-white' : 'bg-mint-bg text-mint',
                        )}
                      >
                        Save {maxSaving}%
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </Reveal>
          )}
        </div>

        <Reveal delay={260}>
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
          <div className="relative">
            <div
              ref={scroller}
              onScroll={syncArrows}
              className="-mx-2 snap-x snap-mandatory overflow-x-auto px-2 pb-6 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              <div className={cn('flex items-stretch gap-5', plans.length < 4 && 'justify-center')}>
            {plans.map((plan, i) => {
              const popular = plan.isPopular || (!plans.some((p) => p.isPopular) && plan.id === popularId)
              // Written card points win; otherwise fall back to the derived list of what the plan switches on.
              const bullets =
                plan.highlights.length > 0
                  ? plan.highlights
                  : featureRows(plan.entitlements)
                      .filter((r) => r.on)
                      .map((r) => r.label)
              const href = plan.ctaUrl ?? `/signup?plan=${plan.id}`
              const inheritsFrom = plan.highlights.length > 0 ? plan.inheritsFrom : null
              const overflows = bullets.length > MAX_CARD_POINTS || (plan.description?.trim().length ?? 0) > DESCRIPTION_CHARS

              return (
                <Reveal
                  key={plan.id}
                  delay={i * 110}
                  className="mk-plan-slot flex shrink-0 snap-start"
                >
                  <PlanPricingCard
                    cardRef=""
                    name={plan.name}
                    description={plan.description}
                    monthlyPrice={plan.monthlyPrice}
                    annualPrice={plan.annualPrice}
                    currency={plan.currency}
                    billing={annual ? 'annual' : 'monthly'}
                    popular={popular}
                    inheritsFrom={inheritsFrom}
                    heading={plan.highlightsHeading}
                    bullets={bullets}
                    maxBullets={MAX_CARD_POINTS}
                    clampDescription
                    more={
                      overflows ? (
                        <PlanDetailsDialog
                          plan={{
                            name: plan.name,
                            description: plan.description,
                            monthlyPrice: plan.monthlyPrice,
                            annualPrice: plan.annualPrice,
                            currency: plan.currency,
                            billing: annual ? 'annual' : 'monthly',
                            popular,
                            inheritsFrom,
                            heading: plan.highlightsHeading,
                            highlights: bullets,
                            entitlements: plan.entitlements,
                            ctaLabel: plan.ctaLabel,
                            ctaHref: href,
                          }}
                        />
                      ) : undefined
                    }
                    footer={plan.ctaLabel ? <PlanCardButton label={plan.ctaLabel} href={href} popular={popular} /> : undefined}
                    className="w-full hover:-translate-y-1"
                  />
                </Reveal>
              )
            })}
              </div>
            </div>
            {(canLeft || canRight) && (
              <div className="mt-1 flex items-center justify-center gap-3">
                {(['left', 'right'] as const).map((side) => {
                  const enabled = side === 'left' ? canLeft : canRight
                  const Icon = side === 'left' ? ChevronLeft : ChevronRight
                  return (
                    <button
                      key={side}
                      type="button"
                      aria-label={side === 'left' ? 'Previous plans' : 'Next plans'}
                      onClick={() => scrollByCard(side === 'left' ? -1 : 1)}
                      disabled={!enabled}
                      className="flex size-10 items-center justify-center rounded-full border border-border-strong bg-card text-foreground shadow-sm transition hover:bg-primary hover:text-primary-foreground disabled:pointer-events-none disabled:opacity-35"
                    >
                      <Icon size={18} />
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {plans.length > 0 && <AddOnsSection addons={addons} plans={plans} />}
      </div>
    </section>
  )
}
