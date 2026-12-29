'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, Minus, Plus, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { formatMoney } from '@/lib/format'
import { LIMITS } from '@/lib/platform/features/registry'
import { cellText, filterGroups, planHas, summaryText, type PublicGroup, type PublicRow } from '@/lib/platform/plans/comparison-layout'
import type { PublicPlan } from '@/lib/platform/plans/public'

/**
 * The pricing page: ONE comparison table. Plans run across the top with their
 * price and call to action, feature categories are expandable headings, and each
 * feature is a row with a tick under every plan that includes it.
 *
 * Presentational. What a plan includes is read from the plan's own resolved
 * entitlements (`planHas`, the same strict `=== true` the guard uses); the
 * categories, their order and their wording come from the admin's layout and can
 * change none of that. Responsive by scrolling: the table keeps its columns and
 * scrolls sideways under a pinned feature column rather than squeezing the plans.
 */

const whole = (n: number, currency: string) => formatMoney(Math.round(n), currency).replace(/\.00$/, '')

/** A limit row's text for one plan: a number, "Unlimited", or null when the plan says nothing. */
function limitCell(entitlements: PublicPlan['entitlements'], key: string): string | null {
  if (!(key in entitlements)) return null
  const v = entitlements[key]
  if (v === null) return 'Unlimited'
  return typeof v === 'number' ? String(v) : null
}

const LIMIT_GROUP_ID = '__limits'

/** How often the example in the search box changes. */
const SUGGESTION_MS = 2600

/** The plan's call to action: a solid, comfortably sized button. */
function PlanCta({ label, href }: { label: string; href: string }) {
  const cls =
    'flex h-10 w-full cursor-pointer items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover hover:shadow-md'
  return href.startsWith('/') ? (
    <Link href={href} className={cls}>
      {label}
    </Link>
  ) : (
    <a href={href} className={cls} rel="noopener">
      {label}
    </a>
  )
}

type SectionRow = Pick<PublicRow, 'key' | 'label' | 'texts'> & { kind: 'tick' | 'level' | 'limit' }

export function PlanComparisonTable({
  plans,
  groups,
  popularId,
  maxSaving,
}: {
  plans: PublicPlan[]
  groups: PublicGroup[]
  popularId: string | null
  maxSaving: number
}) {
  const uid = useId()
  const [annual, setAnnual] = useState(false)
  // Height of the site navbar, so on a wide screen the plan header sticks just under it.
  const [navHeight, setNavHeight] = useState(64)
  useEffect(() => {
    const measure = () => setNavHeight(document.querySelector('header')?.getBoundingClientRect().height ?? 64)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const [query, setQuery] = useState('')

  // The example shown in the search box cycles through features this table really lists, so it
  // always suggests something a visitor can find. A spread of at most eight short names.
  const suggestions = useMemo(() => {
    const names = [...new Set(groups.flatMap((g) => g.rows.map((r) => r.label.trim())))].filter((n) => n.length > 0 && n.length <= 30)
    const step = Math.max(1, Math.floor(names.length / 8))
    return names.filter((_, i) => i % step === 0).slice(0, 8)
  }, [groups])
  const [suggestion, setSuggestion] = useState(0)
  useEffect(() => {
    if (suggestions.length < 2) return
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => setSuggestion((i) => (i + 1) % suggestions.length), SUGGESTION_MS)
    return () => window.clearInterval(id)
  }, [suggestions.length])

  // Usage limits (branches, staff, resources) are values, not ticks. They are ordinary rows of the
  // layout (placed, renamed or hidden in the admin editor). A layout saved before that existed has
  // none, and then they show as a category of their own, last, as they always did.
  const layoutHasLimits = groups.some((g) => g.rows.some((r) => r.kind === 'limit'))
  const hasLimitValue = (key: string) => plans.some((p) => limitCell(p.entitlements, key) !== null)
  const limitRows = useMemo(
    () =>
      LIMITS.filter((l) => plans.some((p) => limitCell(p.entitlements, l.key) !== null)).map((l) => ({
        key: l.key,
        label: l.label,
        cells: plans.map((p) => limitCell(p.entitlements, l.key)),
      })),
    [plans],
  )

  const shownGroups = useMemo(() => filterGroups(groups, { query }), [groups, query])
  const q = query.trim().toLowerCase()
  const shownLimits = (layoutHasLimits ? [] : limitRows).filter((r) => {
    return q === '' || 'usage limits'.includes(q) || r.label.toLowerCase().includes(q)
  })
  const sections = [
    ...shownGroups
      .map((g) => ({
        id: g.id,
        title: g.title,
        // A limit no plan sets has nothing to show.
        rows: g.rows.filter((r) => r.kind !== 'limit' || hasLimitValue(r.key)).map((r): SectionRow => ({ key: r.key, label: r.label, kind: r.kind, texts: r.texts })),
      }))
      .filter((g) => g.rows.length > 0),
    ...(shownLimits.length > 0
      ? [{ id: LIMIT_GROUP_ID, title: 'Usage limits', rows: shownLimits.map((r) => ({ key: r.key, label: r.label, kind: 'limit' as const })) }]
      : []),
  ]

  // Expanded categories. The first opens by default, as in the reference; a search opens every match.
  const [open, setOpen] = useState<Set<string>>(() => new Set(groups.slice(0, 1).map((g) => g.id)))
  const searching = q !== ''
  const isOpen = (id: string) => searching || open.has(id)
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const setAll = (on: boolean) => setOpen(on ? new Set([...groups.map((g) => g.id), LIMIT_GROUP_ID]) : new Set())

  const columns = plans.length
  const minWidth = 240 + columns * 200

  const controls = (
    <div className="flex flex-col gap-6">
      {/* Billing period: label, the switch, and the saving as a small note beneath. */}
      <div>
        <p id={`${uid}-billing`} className="text-base font-semibold text-foreground">
          Billing period
        </p>
        <div className="mt-3 flex items-center gap-3 text-sm">
          <span className={cn('font-medium', !annual ? 'text-foreground' : 'text-muted-foreground')}>Monthly</span>
          <button
            type="button"
            role="switch"
            aria-checked={annual}
            aria-labelledby={`${uid}-billing`}
            onClick={() => setAnnual((a) => !a)}
            className={cn(
              'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
              annual ? 'border-primary bg-primary' : 'border-border-strong bg-muted',
            )}
          >
            <span className={cn('inline-block size-5 rounded-full bg-white shadow transition-transform', annual ? 'translate-x-6' : 'translate-x-1')} />
          </button>
          <span className={cn('font-medium', annual ? 'text-primary' : 'text-muted-foreground')}>Yearly</span>
        </div>
        {maxSaving > 0 && (
          <p className="mt-2.5 inline-flex items-center rounded-full bg-mint-bg px-2.5 py-1 text-[11px] font-bold text-mint">Save up to {maxSaving}% with yearly billing</p>
        )}
      </div>

      {/* Search, then the two expand controls as one tidy pair. */}
      <div className="space-y-3">
        <div className="relative">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search features"
            placeholder={suggestions.length === 0 ? 'Search features' : undefined}
            className="w-full rounded-lg border border-border-strong bg-background py-2.5 pl-9 pr-8 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring"
          />
          {/* The changing example. Decorative (the input has its own label) and gone once the visitor types. */}
          {query === '' && suggestions.length > 0 && (
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-9 right-8 flex items-center overflow-hidden text-sm text-muted-foreground">
              <span className="truncate">
                Search features like{' '}
                <span key={suggestion} className="mk-suggestion-swap inline-block font-medium text-foreground/70">
                  “{suggestions[suggestion % suggestions.length]}”
                </span>
              </span>
            </span>
          )}
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setAll(true)} className="rounded-lg border border-border-strong bg-background px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-accent">
            Expand all
          </button>
          <button type="button" onClick={() => setAll(false)} className="rounded-lg border border-border-strong bg-background px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-accent">
            Collapse all
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="overflow-clip rounded-2xl border border-border-strong bg-card shadow-sm">
      {/* Controls sit above the table on a narrow screen, and in its top-left cell from md up. */}
      <div className="border-b border-border-strong p-5 md:hidden">{controls}</div>

      {/* Below xl the table scrolls sideways, so it scrolls inside this box and its header sticks to the box. From xl it fits, and the header sticks to the page under the navbar. */}
      <div className="max-h-[85vh] overflow-auto xl:max-h-none xl:overflow-visible" style={{ '--sticky-top': navHeight + 'px' } as React.CSSProperties}>
        <table className="w-full border-collapse text-left" style={{ minWidth }}>
          <caption className="sr-only">Compare plans and the features each one includes</caption>
          <colgroup>
            <col style={{ width: '30%' }} />
            {plans.map((p) => (
              <col key={p.id} />
            ))}
          </colgroup>
          <thead>
            <tr className="align-top">
              <th scope="col" className="sticky top-0 xl:top-[var(--sticky-top)] left-0 z-30 hidden border-r border-border bg-card p-8 align-top shadow-[0_2px_6px_-3px_rgba(0,0,0,0.18)] md:table-cell">
                {controls}
              </th>
              <th scope="col" className="sticky top-0 xl:top-[var(--sticky-top)] left-0 z-30 border-r border-border bg-card p-3 text-xs font-medium text-muted-foreground shadow-[0_2px_6px_-3px_rgba(0,0,0,0.18)] md:hidden">
                <span className="sr-only">Feature</span>
                <span aria-hidden>Scroll sideways to compare →</span>
              </th>
              {plans.map((plan) => {
                const monthly = Number(plan.monthlyPrice) || 0
                const yearly = Number(plan.annualPrice) || 0
                const shown = annual && yearly > 0 ? yearly / 12 : monthly
                const popular = plan.id === popularId
                const href = plan.ctaUrl ?? `/signup?plan=${plan.id}`
                return (
                  <th key={plan.id} scope="col" className={cn('sticky top-0 xl:top-[var(--sticky-top)] z-20 border-l border-border bg-card px-5 py-7 text-center align-top font-normal shadow-[0_2px_6px_-3px_rgba(0,0,0,0.18)] sm:px-6', popular && 'bg-accent')}>
                    <p className="font-mono text-[13px] font-semibold uppercase tracking-[0.28em] text-primary">{plan.name}</p>
                    {popular && <p className="mt-2 inline-block rounded-full bg-[#e3b565] px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider text-[#34122a]">Most popular</p>}
                    <p className="mt-3 whitespace-nowrap text-[2.1rem] font-medium leading-none tracking-tight text-foreground tabular-nums">{whole(shown, plan.currency)}</p>
                    <p className="mt-2.5 text-[15px] font-semibold text-foreground">
                      per month<span className="font-normal text-muted-foreground"> billed {annual && yearly > 0 ? 'annually' : 'monthly'}</span>
                    </p>
                    <p className="mt-0.5 min-h-[1.25rem] text-[13px] text-muted-foreground">
                      {annual ? (yearly > 0 ? `${whole(yearly, plan.currency)} billed yearly` : '') : yearly > 0 ? `or ${whole(yearly / 12, plan.currency)}/mo billed annually` : ''}
                    </p>
                    {plan.description?.trim() && <p className="mx-auto mt-4 line-clamp-4 max-w-[17.5rem] border-t border-border pt-4 text-[13px] leading-relaxed text-muted-foreground">{plan.description}</p>}
                    <div className="mx-auto mt-4 max-w-[12rem]">
                      <PlanCta label={plan.ctaLabel ?? 'Start free trial'} href={href} />
                    </div>
                    {plan.trialDays > 0 && <p className="mt-3 text-sm text-foreground/80">{plan.trialDays}-day free trial</p>}
                  </th>
                )
              })}
            </tr>
          </thead>

          {sections.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={columns + 1} className="border-t border-border p-10 text-center text-sm text-muted-foreground">
                  {searching ? (
                    <>
                      No features match “{query}”.{' '}
                      <button type="button" onClick={() => setQuery('')} className="font-semibold text-primary hover:underline">
                        Clear search
                      </button>
                    </>
                  ) : (
                    'Every feature is included in every plan.'
                  )}
                </td>
              </tr>
            </tbody>
          ) : (
            sections.map((section) => {
              const expanded = isOpen(section.id)
              return (
                <tbody key={section.id}>
                  <tr>
                    <th colSpan={columns + 1} scope="colgroup" className="border-t border-border bg-accent/50 p-0 font-normal">
                      <button
                        type="button"
                        onClick={() => toggle(section.id)}
                        aria-expanded={expanded}
                        disabled={searching}
                        className="flex w-full min-w-0 items-center gap-3 px-6 py-4 text-left text-base font-bold text-primary transition-colors hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        {expanded ? <Minus size={16} aria-hidden className="shrink-0" /> : <Plus size={16} aria-hidden className="shrink-0" />}
                        <span className="truncate">{section.title}</span>
                      </button>
                    </th>
                  </tr>
                  {expanded &&
                    section.rows.map((row) => (
                      <tr key={row.key} className="border-t border-border">
                        <th scope="row" className="sticky left-0 z-[1] border-r border-border bg-card px-6 py-4 text-sm font-medium text-foreground sm:text-[15px]">
                          {row.label}
                        </th>
                        {plans.map((plan) => {
                          const popular = plan.id === popularId
                          if (row.kind === 'limit') {
                            const text = limitCell(plan.entitlements, row.key)
                            return (
                              <td key={plan.id} className={cn('border-l border-border px-3 py-3.5 text-center text-sm font-semibold tabular-nums', popular && 'bg-accent/20')}>
                                {text ?? <X size={16} aria-hidden className="mx-auto text-muted-foreground/60" />}
                              </td>
                            )
                          }
                          if (row.kind === 'level') {
                            // A summary row (dashboard version, customer management level) from the plan's
                            // real features, or the administrator's own words for it on this plan.
                            const level = cellText(row, plan) ?? summaryText(row.key, plan.entitlements)
                            return (
                              <td key={plan.id} className={cn('border-l border-border px-3 py-3.5 text-center text-sm font-semibold', popular && 'bg-accent/20')}>
                                {level ?? <X size={16} aria-hidden className="mx-auto text-muted-foreground/60" />}
                                {level === null && <span className="sr-only">Not included in {plan.name}</span>}
                              </td>
                            )
                          }
                          const has = planHas(plan.entitlements, row.key)
                          // Words in place of the tick, for a plan that really includes the feature (cellText checks that).
                          const words = cellText(row, plan)
                          return (
                            <td key={plan.id} className={cn('border-l border-border px-3 py-3.5 text-center', popular && 'bg-accent/20')}>
                              {words ? (
                                <span className="text-sm font-semibold text-foreground">{words}</span>
                              ) : has ? (
                                <Check size={18} aria-hidden className="mx-auto text-primary" />
                              ) : (
                                <X size={16} aria-hidden className="mx-auto text-muted-foreground/60" />
                              )}
                              <span className="sr-only">{has ? `Included in ${plan.name}${words ? `: ${words}` : ''}` : `Not included in ${plan.name}`}</span>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                </tbody>
              )
            })
          )}
        </table>
      </div>
    </div>
  )
}
