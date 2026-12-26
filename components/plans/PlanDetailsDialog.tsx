'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, CheckCircle2, Gauge, Layers, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { formatMoney } from '@/lib/format'
import { LIMITS, featuresByModule, limitSentence } from '@/lib/platform/features/registry'
import { PlanCardButton } from './PlanPricingCard'

/**
 * "View full details" for a plan card: opens a dialog with everything the card
 * had to cut — the whole description, every card point, and the complete list
 * of what the plan switches on, grouped like the dashboard sidebar. Display
 * only; what a plan really includes is still decided by its entitlements.
 *
 * Rendered through a portal into the marketing root: the scroll-reveal wrapper
 * around a card uses `will-change: transform`, which would otherwise trap a
 * `position: fixed` dialog inside the card's box.
 */

type Entitlements = Record<string, number | boolean | string | null>

export type PlanDetails = {
  name: string
  description: string | null
  monthlyPrice: string
  annualPrice: string
  currency: string
  billing: 'monthly' | 'annual'
  popular: boolean
  inheritsFrom: string | null
  heading: string | null
  highlights: string[]
  entitlements: Entitlements
  ctaLabel: string | null
  ctaHref: string
}

const whole = (n: number, currency: string) => formatMoney(Math.round(n), currency).replace(/\.00$/, '')

export function PlanDetailsDialog({ plan, className }: { plan: PlanDetails; className?: string }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()

  const close = useCallback(() => {
    setOpen(false)
    trigger.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtn.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
        return
      }
      if (e.key !== 'Tab' || !panel.current) return
      // Keep Tab inside the dialog.
      const items = panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  const monthly = Number(plan.monthlyPrice) || 0
  const yearly = Number(plan.annualPrice) || 0
  const price = plan.billing === 'annual' && yearly > 0 ? yearly / 12 : monthly
  const saving = monthly > 0 && yearly > 0 ? Math.round((1 - yearly / (monthly * 12)) * 100) : 0

  const groups = featuresByModule()
    .map(({ module, features }) => ({ module, features: features.filter((f) => plan.entitlements[f.key] === true) }))
    .filter((g) => g.features.length > 0)
  const featureTotal = groups.reduce((n, g) => n + g.features.length, 0)
  const limits = LIMITS.flatMap((l) => {
    if (!(l.key in plan.entitlements)) return []
    const s = limitSentence(l.key, plan.entitlements[l.key])
    return s ? [s] : []
  })

  const root = typeof document === 'undefined' ? null : (document.querySelector('.marketing-root') ?? document.body)

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn(
          'group inline-flex items-center gap-1 text-[11px] font-bold underline-offset-4 transition hover:underline',
          plan.popular ? 'text-[#e3b565]' : 'text-primary',
          className,
        )}
      >
        View full details
        <ArrowUpRight size={12} aria-hidden className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </button>

      {open &&
        root &&
        createPortal(
          <div
            className="mk-dialog-backdrop fixed inset-0 z-[60] flex items-end justify-center bg-[#1c0a17]/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) close()
            }}
          >
            <div
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="mk-dialog-panel flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-card text-foreground shadow-2xl sm:rounded-3xl"
            >
              {/* Header */}
              <div className="relative shrink-0 overflow-hidden bg-gradient-to-b from-[#561a33] to-[#35101f] px-6 pb-6 pt-6 text-white sm:px-8">
                <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-[#e3b565]/15 blur-3xl" />
                <button
                  ref={closeBtn}
                  type="button"
                  onClick={close}
                  aria-label="Close plan details"
                  className="absolute right-4 top-4 rounded-xl p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                  <X size={20} />
                </button>
                <div className="relative flex flex-wrap items-center gap-2 pr-10">
                  <h3 id={titleId} className="text-2xl font-extrabold tracking-tight">
                    {plan.name}
                  </h3>
                  {plan.popular && (
                    <span className="rounded-full bg-[#e3b565] px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider text-[#34122a]">
                      Most Popular
                    </span>
                  )}
                </div>
                <div className="relative mt-3 flex flex-wrap items-end gap-x-3 gap-y-1">
                  <p className="flex items-baseline gap-1">
                    <span className="text-4xl font-extrabold tabular-nums tracking-tight">{whole(price, plan.currency)}</span>
                    <span className="text-sm font-semibold text-white/75">/mo</span>
                  </p>
                  <p className="pb-1 text-xs font-medium text-[#e3b565]">
                    {plan.billing === 'annual' && yearly > 0
                      ? `Billed ${whole(yearly, plan.currency)} yearly`
                      : yearly > 0
                        ? `${whole(yearly / 12, plan.currency)}/mo billed annually`
                        : ''}
                    {saving > 0 && ` · save ${saving}%`}
                  </p>
                </div>
              </div>

              {/* Body */}
              <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-6 py-6 sm:px-8">
                {plan.description?.trim() && (
                  <section aria-label="About this plan">
                    <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{plan.description.trim()}</p>
                  </section>
                )}

                {plan.highlights.length > 0 && (
                  <section aria-label="Highlights">
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
                      {plan.heading?.trim() || (plan.inheritsFrom ? `Everything in ${plan.inheritsFrom}, plus` : 'Highlights')}
                    </h4>
                    <ul className="mt-3 grid gap-x-6 gap-y-2.5 text-[13px] leading-snug sm:grid-cols-2">
                      {plan.highlights.map((h, i) => (
                        <li key={`${i}-${h}`} className="flex items-start gap-2">
                          <CheckCircle2 size={15} aria-hidden className="mt-0.5 shrink-0 text-mint" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {limits.length > 0 && (
                  <section aria-label="Limits">
                    <h4 className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-primary">
                      <Gauge size={13} aria-hidden /> Capacity
                    </h4>
                    <ul className="mt-3 flex flex-wrap gap-2">
                      {limits.map((l) => (
                        <li key={l} className="rounded-full border border-border-strong bg-muted px-3 py-1 text-xs font-semibold">
                          {l}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {featureTotal > 0 && (
                  <section aria-label="Everything included">
                    <h4 className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-primary">
                      <Layers size={13} aria-hidden /> Everything included
                    </h4>
                    <div className="mt-3 space-y-3">
                      {groups.map(({ module, features }) => (
                        <div key={module.id} className="rounded-2xl border border-border-strong bg-muted/60 p-4">
                          <p className="text-sm font-bold">{module.label}</p>
                          <ul className="mt-2.5 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                            {features.map((f) => (
                              <li key={f.key} className="text-[12.5px] leading-snug">
                                <span className="flex items-start gap-2 font-semibold">
                                  <CheckCircle2 size={14} aria-hidden className="mt-0.5 shrink-0 text-primary" />
                                  {f.label}
                                </span>
                                <span className="ml-[22px] mt-0.5 block text-[11.5px] text-muted-foreground">{f.description}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              {/* Footer */}
              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border-strong bg-muted px-6 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-8">
                <button
                  type="button"
                  onClick={close}
                  className="rounded-xl px-4 py-2.5 text-xs font-bold text-muted-foreground transition hover:bg-accent"
                >
                  Close
                </button>
                {plan.ctaLabel && (
                  <div className="sm:w-64" onClick={close}>
                    <PlanCardButton label={plan.ctaLabel} href={plan.ctaHref} popular />
                  </div>
                )}
              </div>
            </div>
          </div>,
          root,
        )}
    </>
  )
}
