'use client'

import { featureLabel } from '@/lib/platform/features/registry'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import type { PublicPlan, PublicEntitlementValue } from '@/lib/platform/plans/public'
import { PlanCardButton, PlanPricingCard } from '@/components/plans/PlanPricingCard'
import type { PublicAddon } from '@/lib/platform/plans/addons'
import { AddOnsSection } from './AddOnsSection'
import { Reveal } from '../ui/Reveal'
import { SectionHeading } from '../ui/SectionHeading'

const LIMITS: [string, string][] = [
  ['max_branches', 'branches'],
  ['max_staff', 'staff accounts'],
  ['max_resources', 'bookable resources'],
]

const MODULES: Record<string, string> = {
  'module.payroll': 'Payroll & payslips',
  'module.expenses': 'Expenses & P&L',
  'module.events': 'Tournaments & events',
}

/**
 * Keys that still exist on older plan rows but no longer gate anything. Reports
 * are open to every plan, so a stale `module.reports: false` must not render as
 * a missing feature on the pricing cards.
 */
const RETIRED_KEYS = new Set<string>()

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

export function PricingSection({ plans, addons = [] }: { plans: PublicPlan[]; addons?: PublicAddon[] }) {
  const [annual, setAnnual] = useState(false)

  // Sideways scrolling: arrows appear only in the directions that still have cards to reveal.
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
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 320) + 24), behavior: 'smooth' })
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
    <section id="pricing" className="scroll-mt-16 bg-muted py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <SectionHeading
          eyebrow="Pricing"
          title={
            <>
              Simple plans that <span className="mk-gradient-text">grow with you.</span>
            </>
          }
          subtitle="Pick a plan, claim your subdomain and start taking bookings."
        />

        {plans.length > 0 && (
          <Reveal delay={200}>
            <div className="mt-10 flex items-center justify-center">
              <div
                role="group"
                aria-label="Billing period"
                className="relative inline-grid grid-cols-2 rounded-full border border-border-strong bg-card p-1 text-sm font-semibold shadow-sm"
              >
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-y-1 w-[calc(50%-0.25rem)] rounded-full bg-primary shadow transition-transform duration-300 ease-out',
                    annual ? 'translate-x-full' : 'translate-x-0',
                  )}
                />
                {[
                  { label: 'Monthly', value: false },
                  { label: 'Yearly', value: true },
                ].map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    aria-pressed={annual === o.value}
                    onClick={() => setAnnual(o.value)}
                    className={cn(
                      'relative z-10 rounded-full px-6 py-2 transition-colors',
                      annual === o.value ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {o.label}
                    {o.value && maxSaving > 0 && (
                      <span
                        className={cn(
                          'ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                          annual ? 'bg-white/20 text-white' : 'bg-mint-bg text-mint',
                        )}
                      >
                        Save {maxSaving}%
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </Reveal>
        )}

        {plans.length === 0 ? (
          <Reveal>
            <div className="mx-auto mt-12 max-w-md rounded-2xl border border-border-strong bg-card p-8 text-center shadow-sm">
              <p className="font-semibold">Plans are being finalised.</p>
              <p className="mt-1 text-sm text-muted-foreground">Create your workspace and pick a plan when you&apos;re ready.</p>
            </div>
          </Reveal>
        ) : (
          // One horizontal row: every plan side by side, swiped or scrolled sideways when they don't all fit.
          // The vertical padding leaves room for the "Most popular" badge, hover lift and the popular card's scale.
          <div className="relative mt-8">
            {(['left', 'right'] as const).map((side) => {
              const show = side === 'left' ? canLeft : canRight
              const Icon = side === 'left' ? ChevronLeft : ChevronRight
              return (
                <button
                  key={side}
                  type="button"
                  aria-label={side === 'left' ? 'Previous plans' : 'Next plans'}
                  onClick={() => scrollByCard(side === 'left' ? -1 : 1)}
                  tabIndex={show ? 0 : -1}
                  className={cn(
                    'absolute top-1/2 z-20 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-card text-foreground shadow-lg transition hover:bg-primary hover:text-primary-foreground',
                    side === 'left' ? 'left-0 sm:left-2' : 'right-0 sm:right-2',
                    show ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  <Icon size={20} />
                </button>
              )
            })}
          <div ref={scroller} onScroll={syncArrows} className="-mx-4 overflow-x-auto px-4 pb-8 pt-8 [scrollbar-width:none] sm:-mx-6 sm:px-6 [&::-webkit-scrollbar]:hidden">
            <div className="mx-auto flex w-max snap-x snap-mandatory items-stretch gap-6">
            {plans.map((plan, i) => {
              const popular = plan.isPopular || (!plans.some((p) => p.isPopular) && plan.id === popularId)
              // Written card points win; otherwise fall back to the derived list of what the plan switches on.
              const bullets =
                plan.highlights.length > 0
                  ? plan.highlights
                  : featureRows(plan.entitlements)
                      .filter((r) => r.on)
                      .map((r) => r.label)

              return (
                <Reveal key={plan.id} delay={i * 110} className="flex w-[19rem] shrink-0 snap-center sm:w-[21rem]">
                  <PlanPricingCard
                    cardRef=""
                    name={plan.name}
                    description={plan.description}
                    monthlyPrice={plan.monthlyPrice}
                    annualPrice={plan.annualPrice}
                    currency={plan.currency}
                    billing={annual ? 'annual' : 'monthly'}
                    popular={popular}
                    inheritsFrom={plan.highlights.length > 0 ? plan.inheritsFrom : null}
                    heading={plan.highlightsHeading}
                    bullets={bullets}
                    footer={
                      plan.ctaLabel ? (
                        <PlanCardButton label={plan.ctaLabel} href={plan.ctaUrl ?? `/signup?plan=${plan.id}`} popular={popular} />
                      ) : undefined
                    }
                    className="w-full transition duration-300 hover:-translate-y-1"
                  />
                </Reveal>
              )
            })}
            </div>
          </div>
          </div>
        )}

        {plans.length > 0 && <AddOnsSection addons={addons} plans={plans} />}
      </div>
    </section>
  )
}
