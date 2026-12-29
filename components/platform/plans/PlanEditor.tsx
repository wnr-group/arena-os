'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AlertTriangle, ArrowDown, ArrowUp, Check, Infinity as InfinityIcon, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { savePlan } from '@/lib/actions/plan-catalogue'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { PageHeader, SectionCard } from '@/components/platform/ui/primitives'
import { cn } from '@/lib/utils/cn'
import {
  FEATURES,
  FEATURE_KEYS,
  LIMITS,
  LIMIT_KEYS,
  featureLabel,
  featuresByModule,
  requiredKeys,
  type FeatureDef,
} from '@/lib/platform/features/registry'
import {
  grantedModules,
  resolveEffective,
  type EntitlementValue,
  type LadderPlan,
} from '@/lib/platform/features/resolve'
import { PlanCardButton, PlanPricingCard } from '@/components/plans/PlanPricingCard'
import { highlightWarnings } from '@/lib/platform/features/highlights'
import { FeaturePicker, type RowState } from './FeaturePicker'

/**
 * Create or edit a plan. The browser never decides access: it sends the plan's
 * own selections to savePlan(), which re-validates everything. What it does do
 * is run the SAME resolver the guard uses (features/resolve.ts) over the draft,
 * so the preview and the warnings describe exactly what the server will grant.
 */

export type EditorPlan = {
  id: string
  name: string
  code: string | null
  description: string | null
  monthlyPrice: string
  annualPrice: string
  currency: string
  active: boolean
  tier: number | null
  trialDays: number
  isPopular: boolean
  highlights: string[]
  highlightsHeading: string | null
  ctaLabel: string | null
  ctaUrl: string | null
  sortOrder: number
  liveSubscriberCount: number
  entitlements: { key: string; value: unknown }[]
}

const input =
  'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring disabled:opacity-60'
const labelCls = 'text-xs font-medium text-muted-foreground'

const toLadder = (p: EditorPlan): LadderPlan => ({
  id: p.id,
  tier: p.tier,
  entitlements: Object.fromEntries(p.entitlements.map((e) => [e.key, e.value as EntitlementValue])),
})

type LimitDraft = { mode: 'unset' | 'unlimited' | 'number'; n: string }

function limitsFrom(plan: EditorPlan | undefined): Record<string, LimitDraft> {
  return Object.fromEntries(
    LIMITS.map((l) => {
      const row = plan?.entitlements.find((e) => e.key === l.key)
      const d: LimitDraft = !row
        ? { mode: 'unset', n: '' }
        : row.value === null
          ? { mode: 'unlimited', n: '' }
          : { mode: 'number', n: String(row.value) }
      return [l.key, d]
    }),
  )
}

export function PlanEditor({
  plan,
  allPlans,
  universal,
}: {
  plan?: EditorPlan
  /** Every plan, including this one — the ladder the preview resolves against. */
  allPlans: EditorPlan[]
  universal: string[]
}) {
  const router = useRouter()
  const confirm = useConfirm()
  const [pending, start] = useTransition()
  const editing = Boolean(plan)

  const [name, setName] = useState(plan?.name ?? '')
  const [description, setDescription] = useState(plan?.description ?? '')
  const [monthly, setMonthly] = useState(plan?.monthlyPrice ?? '')
  const [annual, setAnnual] = useState(plan?.annualPrice ?? '')
  const [trialDays, setTrialDays] = useState(String(plan?.trialDays ?? 0))
  const [sortOrder, setSortOrder] = useState(String(plan?.sortOrder ?? 0))
  const [isPopular, setIsPopular] = useState(plan?.isPopular ?? false)
  const [active, setActive] = useState(plan?.active ?? true)
  const [highlights, setHighlights] = useState<string[]>(plan?.highlights ?? [])
  const [heading, setHeading] = useState(plan?.highlightsHeading ?? '')
  const [ctaLabel, setCtaLabel] = useState(plan?.ctaLabel ?? '')
  const [ctaUrl, setCtaUrl] = useState(plan?.ctaUrl ?? '')
  const others = useMemo(() => allPlans.filter((p) => p.id !== plan?.id), [allPlans, plan?.id])
  const maxTier = Math.max(0, ...others.map((p) => p.tier ?? 0))
  const [tier, setTier] = useState<number | null>(plan ? plan.tier : maxTier + 1)
  const [limits, setLimits] = useState(() => limitsFrom(plan))
  const [selected, setSelected] = useState<Set<string>>(
    () =>
      new Set(
        (plan?.entitlements ?? [])
          .filter((e) => e.value === true && FEATURE_KEYS.includes(e.key))
          .map((e) => e.key),
      ),
  )
  const [error, setError] = useState<string | null>(null)

  const universalSet = useMemo(() => new Set(universal), [universal])
  const nameOf = (id: string) => allPlans.find((p) => p.id === id)?.name ?? 'a lower plan'

  // What this tier receives from below, independent of this plan's own picks.
  const inheritedOnly = useMemo(
    () =>
      resolveEffective({
        current: { id: '__draft__', tier, entitlements: {} },
        ladder: others.map(toLadder),
        universal: [],
      }),
    [others, tier],
  )

  const draftEntitlements = (): Record<string, EntitlementValue> => {
    // Keys the catalogue does not manage (operator-added) ride along untouched.
    const out: Record<string, EntitlementValue> = {}
    for (const e of plan?.entitlements ?? []) {
      if (!FEATURE_KEYS.includes(e.key) && !LIMIT_KEYS.includes(e.key)) out[e.key] = e.value as EntitlementValue
    }
    for (const k of selected) out[k] = true
    for (const [k, d] of Object.entries(limits)) {
      if (d.mode === 'unlimited') out[k] = null
      else if (d.mode === 'number' && d.n.trim() !== '' && Number.isFinite(Number(d.n))) out[k] = Number(d.n)
    }
    return out
  }

  const draft = useMemo(
    () =>
      resolveEffective({
        current: { id: plan?.id ?? '__draft__', tier, entitlements: draftEntitlements() },
        ladder: others.map(toLadder),
        universal,
      }),
    // draftEntitlements closes over selected/limits/plan
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [others, tier, universal, selected, limits, plan],
  )

  const effectiveCount = FEATURES.filter((f) => draft.entitlements[f.key] === true).length
  const cleanHighlights = highlights.map((h) => h.trim()).filter(Boolean)
  const warnings = useMemo(
    () => highlightWarnings(cleanHighlights, (key) => draft.entitlements[key] === true),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [highlights, draft],
  )
  // The tier directly below, for "Everything in X, plus".
  const inheritsFrom =
    tier === null
      ? null
      : (others
          .filter((p) => p.tier !== null && p.tier < tier)
          .sort((a, b) => b.tier! - a.tier!)[0]?.name ?? null)

  const rowState = (f: FeatureDef): RowState => {
    if (universalSet.has(f.key)) {
      return { checked: true, locked: true, note: 'Included for every plan', tone: 'universal' }
    }
    const inh = inheritedOnly.sources[f.key]
    if (inheritedOnly.entitlements[f.key] === true && inh?.kind === 'plan') {
      return { checked: true, locked: true, note: `Included from ${nameOf(inh.planId)}`, tone: 'inherited' }
    }
    return { checked: selected.has(f.key), locked: false, tone: 'own' }
  }

  const isEffectiveHere = (key: string) =>
    universalSet.has(key) || inheritedOnly.entitlements[key] === true || selected.has(key)

  const toggle = (f: FeatureDef) => {
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(f.key)) {
        next.delete(f.key)
        // Take dependants with it rather than leave a plan the server would refuse.
        const dependants = FEATURES.filter((d) => next.has(d.key) && requiredKeys(d.key).includes(f.key))
        for (const d of dependants) next.delete(d.key)
        if (dependants.length > 0) toast.info(`Also removed ${dependants.map((d) => d.label).join(', ')}, which needs ${f.label}.`)
      } else {
        next.add(f.key)
        const missing = requiredKeys(f.key).filter((r) => !isEffectiveHere(r) && !next.has(r))
        for (const r of missing) next.add(r)
        if (missing.length > 0) toast.info(`Also added ${missing.map(featureLabel).join(', ')}, which ${f.label} needs.`)
      }
      return next
    })
  }

  const setMany = (features: FeatureDef[], on: boolean) => {
    if (on) {
      // Say so when a selection brings in features it needs (a widget's report), as a single toggle does.
      const wanted = new Set(features.map((f) => f.key))
      const pulled = new Set<string>()
      for (const f of features) for (const r of requiredKeys(f.key)) if (!isEffectiveHere(r) && !selected.has(r) && !wanted.has(r)) pulled.add(r)
      if (pulled.size > 0) toast.info(`Also added ${[...pulled].map(featureLabel).join(', ')}, which the selection needs.`)
    }
    setSelected((cur) => {
      const next = new Set(cur)
      for (const f of features) {
        if (on) {
          next.add(f.key)
          for (const r of requiredKeys(f.key)) if (!isEffectiveHere(r)) next.add(r)
        } else {
          next.delete(f.key)
        }
      }
      // Anything left that needs a prerequisite which is no longer included goes too.
      for (const d of FEATURES) {
        if (next.has(d.key) && requiredKeys(d.key).some((r) => !universalSet.has(r) && inheritedOnly.entitlements[r] !== true && !next.has(r))) {
          next.delete(d.key)
        }
      }
      return next
    })
  }

  // ── what saving would take away from businesses that are live today ───────
  const impact = () => {
    if (!plan) return { lost: [] as string[], businesses: 0 }
    const before = new Map<string, Set<string>>()
    const after = new Map<string, Set<string>>()
    const universalNow = universal
    const draftLadder = [...others.map(toLadder), { id: plan.id, tier, entitlements: draftEntitlements() }]
    for (const p of allPlans.filter((x) => x.liveSubscriberCount > 0)) {
      const orig = resolveEffective({ current: toLadder(p), ladder: allPlans.map(toLadder), universal: universalNow })
      const now = resolveEffective({
        current: draftLadder.find((d) => d.id === p.id) ?? toLadder(p),
        ladder: draftLadder,
        universal: universalNow,
      })
      before.set(p.id, grantedModules(orig.entitlements))
      after.set(p.id, grantedModules(now.entitlements))
    }
    const lost = new Set<string>()
    let businesses = 0
    for (const p of allPlans) {
      const b = before.get(p.id)
      const a = after.get(p.id)
      if (!b || !a) continue
      const gone = [...b].filter((k) => !a.has(k))
      if (gone.length > 0) {
        businesses += p.liveSubscriberCount
        gone.forEach((k) => lost.add(k))
      }
    }
    return { lost: [...lost].map(featureLabel), businesses }
  }

  const submit = () => {
    setError(null)
    const limitPayload: Record<string, number | null> = {}
    for (const [k, d] of Object.entries(limits)) {
      if (d.mode === 'unlimited') limitPayload[k] = null
      else if (d.mode === 'number') {
        const n = Number(d.n)
        if (d.n.trim() === '' || !Number.isInteger(n) || n < 0) {
          setError(`Enter a whole number for ${LIMITS.find((l) => l.key === k)?.label ?? k}, or choose Unlimited.`)
          return
        }
        limitPayload[k] = n
      }
    }

    start(async () => {
      if (warnings.length > 0) {
        const ok = await confirm({
          title: 'Some card points mention things this plan doesn’t include',
          description: warnings
            .map((w) => `“${w.text}” mentions ${w.missing.map((m) => m.label).join(', ')}`)
            .join('. ') + '. Customers may expect these. Save anyway?',
          confirmText: 'Save anyway',
          variant: 'default',
        })
        if (!ok) return
      }
      if (plan) {
        const { lost, businesses } = impact()
        const retiring = plan.active && !active && plan.liveSubscriberCount > 0
        if (lost.length > 0 || retiring) {
          const ok = await confirm({
            title: lost.length > 0 ? 'This removes features from live businesses' : `Retire ${plan.name}?`,
            description:
              (lost.length > 0
                ? `${businesses} business${businesses === 1 ? '' : 'es'} will lose access to ${lost.join(', ')} the next time they load a page. Their data is not deleted, and access returns if the feature is added back. `
                : '') +
              (retiring
                ? `${plan.liveSubscriberCount} business${plan.liveSubscriberCount === 1 ? '' : 'es'} stay on ${plan.name} and keep what it includes; it just stops being offered.`
                : ''),
            confirmText: 'Save changes',
            variant: lost.length > 0 ? 'destructive' : 'default',
          })
          if (!ok) return
        }
      }

      const res = await savePlan({
        id: plan?.id,
        name,
        description: description.trim() === '' ? null : description,
        monthlyPrice: monthly,
        annualPrice: annual,
        currency: 'INR',
        trialDays: Number(trialDays) || 0,
        tier,
        sortOrder: Number(sortOrder) || 0,
        isPopular,
        highlights: cleanHighlights,
        highlightsHeading: heading.trim() || null,
        ctaLabel: ctaLabel.trim() || null,
        ctaUrl: ctaUrl.trim(),
        active,
        features: [...selected],
        limits: limitPayload,
      })
      if (res.error) {
        setError(res.error)
        toast.error(res.error)
        return
      }
      toast.success(plan ? 'Plan saved' : 'Plan created')
      router.push('/admin/plans')
      router.refresh()
    })
  }

  const tierOptions = Array.from({ length: Math.max(maxTier, tier ?? 0) + 1 }, (_, i) => i + 1)
  const sharing = (t: number) => others.filter((p) => p.tier === t).map((p) => p.name)

  return (
    <div>
      <PageHeader
        back={{ href: '/admin/plans', label: 'All plans' }}
        title={editing ? `Edit ${plan!.name}` : 'New plan'}
        description="Pick what this plan includes. Each tier automatically receives everything from the tiers below it, so you only choose what is new."
      />

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div className="space-y-6">
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          {editing && plan!.liveSubscriberCount > 0 && (
            <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
              {plan!.liveSubscriberCount} business{plan!.liveSubscriberCount === 1 ? ' is' : 'es are'} on this plan. Changes apply to them on their next page load.
            </p>
          )}

          <SectionCard title="Plan details" description="What the plan is called and what it costs.">
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="pl-name">Plan name</label>
                <input id="pl-name" className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Growth" maxLength={60} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls} htmlFor="pl-desc">Short description</label>
                <input id="pl-desc" className={input} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="For venues running several rooms and a kitchen." maxLength={200} />
              </div>
              <div>
                <label className={labelCls} htmlFor="pl-monthly">Monthly price (₹)</label>
                <input id="pl-monthly" className={input} value={monthly} onChange={(e) => setMonthly(e.target.value)} inputMode="decimal" placeholder="7999" />
              </div>
              <div>
                <label className={labelCls} htmlFor="pl-annual">Yearly price (₹)</label>
                <input id="pl-annual" className={input} value={annual} onChange={(e) => setAnnual(e.target.value)} inputMode="decimal" placeholder="79990" />
                <AnnualHint monthly={monthly} annual={annual} />
              </div>
              <div>
                <label className={labelCls} htmlFor="pl-trial">Free trial (days)</label>
                <input id="pl-trial" className={input} value={trialDays} onChange={(e) => setTrialDays(e.target.value)} inputMode="numeric" />
                <p className="mt-1 text-xs text-muted-foreground">0 for no trial.</p>
              </div>
              <div>
                <label className={labelCls} htmlFor="pl-order">Display order</label>
                <input id="pl-order" className={input} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} inputMode="numeric" />
                <p className="mt-1 text-xs text-muted-foreground">Lower numbers are listed first on the pricing page.</p>
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={isPopular} onChange={(e) => setIsPopular(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                <span>
                  <span className="block font-medium">Mark as recommended</span>
                  <span className="text-xs text-muted-foreground">Highlights the plan on the pricing page.</span>
                </span>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                <span>
                  <span className="block font-medium">Offered for sale</span>
                  <span className="text-xs text-muted-foreground">Turn off to retire it. Businesses already on it keep it.</span>
                </span>
              </label>
            </div>
          </SectionCard>

          <SectionCard
            title="Tier"
            description="Where the plan sits on the ladder. A plan includes everything from every tier below it."
          >
            <div className="space-y-3 p-5">
              <label className={labelCls} htmlFor="pl-tier">Position</label>
              <select
                id="pl-tier"
                className={input}
                value={tier === null ? 'none' : String(tier)}
                onChange={(e) => setTier(e.target.value === 'none' ? null : Number(e.target.value))}
              >
                {tierOptions.map((t) => {
                  const who = sharing(t)
                  return (
                    <option key={t} value={t}>
                      Tier {t}
                      {t === 1 ? ' — entry level' : ''}
                      {who.length > 0 ? ` · same level as ${who.join(', ')}` : t > maxTier ? ' · new top tier' : ''}
                    </option>
                  )
                })}
                <option value="none">Standalone — inherits nothing</option>
              </select>
              <p className="text-xs text-muted-foreground">
                {tier === null
                  ? 'A standalone plan receives only the universal features and what you pick below. Use it for one-off or legacy plans.'
                  : tier === 1
                    ? 'The entry tier receives the universal features plus what you pick below.'
                    : `Receives the universal features and everything in tiers 1–${tier - 1}, plus what you pick below.`}
              </p>
            </div>
          </SectionCard>

          <SectionCard
            title="Plan card"
            description="The plain-language points customers read on the pricing page. They describe the plan; the features you tick below decide what it can actually do."
          >
            <div className="space-y-3 p-5">
              <div>
                <label className={labelCls} htmlFor="pl-heading">Heading above the points</label>
                <input id="pl-heading" className={input} value={heading} maxLength={60} onChange={(e) => setHeading(e.target.value)} placeholder={inheritsFrom ? `Everything in ${inheritsFrom}, plus` : 'e.g. What’s included'} />
                <p className="mt-1 text-xs text-muted-foreground">Shown in capitals above the points. Leave empty to use the automatic one{inheritsFrom ? '' : ' (none for the entry plan)'}.</p>
              </div>
              {highlights.length === 0 && (
                <p className="text-sm text-muted-foreground">No points yet. Add a few short lines, for example “Live session timers & calendar”.</p>
              )}
              {highlights.map((h, i) => {
                const w = warnings.find((x) => x.text === h.trim())
                return (
                  <div key={i}>
                    <div className="flex items-center gap-1.5">
                      <input
                        aria-label={`Card point ${i + 1}`}
                        className={cn(input, w && 'border-warning ring-1 ring-warning/40')}
                        value={h}
                        maxLength={200}
                        placeholder="e.g. Snack menu, KOT & counter orders"
                        onChange={(e) => setHighlights((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))}
                      />
                      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => setHighlights((cur) => { const n = [...cur]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n })} className="rounded-md p-2 text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowUp size={15} /></button>
                      <button type="button" aria-label="Move down" disabled={i === highlights.length - 1} onClick={() => setHighlights((cur) => { const n = [...cur]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n })} className="rounded-md p-2 text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowDown size={15} /></button>
                      <button type="button" aria-label="Remove point" onClick={() => setHighlights((cur) => cur.filter((_, j) => j !== i))} className="rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 size={15} /></button>
                    </div>
                    {w && (
                      <p role="alert" className="mt-1 flex items-start gap-1.5 text-xs text-warning">
                        <AlertTriangle size={13} className="mt-px shrink-0" aria-hidden />
                        This mentions {w.missing.map((m) => m.label).join(', ')}, which this plan does not include. Tick it below or reword the point.
                      </p>
                    )}
                  </div>
                )
              })}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setHighlights((cur) => [...cur, ''])}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-40"
                >
                  <Plus size={14} aria-hidden /> Add point
                </button>
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => {
                    const labels = FEATURES.filter((f) => selected.has(f.key) && !universalSet.has(f.key) && inheritedOnly.entitlements[f.key] !== true).map((f) => f.label)
                    setHighlights((cur) => [...cur, ...labels.filter((l) => !cur.includes(l))])
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-40"
                >
                  <Sparkles size={14} aria-hidden /> Suggest from the features I ticked
                </button>
                <span className="ml-auto text-xs text-muted-foreground">{highlights.length} point{highlights.length === 1 ? '' : 's'}</span>
              </div>
              <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="pl-cta-label">Action button text</label>
                  <input id="pl-cta-label" className={input} value={ctaLabel} maxLength={40} onChange={(e) => setCtaLabel(e.target.value)} placeholder="Start 14-Day Free Trial" />
                  <p className="mt-1 text-xs text-muted-foreground">Leave empty for no button.</p>
                </div>
                <div>
                  <label className={labelCls} htmlFor="pl-cta-url">Button link</label>
                  <input id="pl-cta-url" className={input} value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} placeholder="/signup, https://… or mailto:…" disabled={!ctaLabel.trim()} />
                  <p className="mt-1 text-xs text-muted-foreground">Leave empty to open the signup page with this plan chosen.</p>
                </div>
              </div>
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                Only list what this plan really includes. Anything promised here that the plan doesn’t grant will disappoint customers, and you’ll be warned before saving.
              </p>
            </div>
          </SectionCard>

          <SectionCard title="Features" description="Choose what this plan adds. Locked rows are already included.">
            <div className="p-5">
              <FeaturePicker
                rowState={rowState}
                onToggle={toggle}
                onSetMany={setMany}
                onClear={() => setSelected(new Set())}
                clearLabel="Clear my selections"
                selectedLabel={
                  <>
                    <span className="font-medium text-foreground">{effectiveCount}</span> of {FEATURES.length} features included
                    {' · '}
                    <span className="font-medium text-foreground">{selected.size}</span> added by this plan
                  </>
                }
              />
            </div>
          </SectionCard>

          <SectionCard title="Limits" description="How much of each a business on this plan can use. Leave as “Same as lower tier” to inherit.">
            <div className="divide-y">
              {LIMITS.map((l) => {
                const d = limits[l.key]
                const inh = inheritedOnly.entitlements[l.key]
                const inheritedText =
                  l.key in inheritedOnly.entitlements
                    ? inh === null
                      ? 'Unlimited'
                      : String(inh)
                    : null
                return (
                  <div key={l.key} className="grid items-center gap-3 px-5 py-4 sm:grid-cols-[1fr_auto]">
                    <div>
                      <p className="text-sm font-medium">{l.label}</p>
                      <p className="text-xs text-muted-foreground">{l.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`${l.label} limit type`}
                        className={cn(input, 'w-auto')}
                        value={d.mode}
                        onChange={(e) => setLimits((cur) => ({ ...cur, [l.key]: { ...cur[l.key], mode: e.target.value as LimitDraft['mode'] } }))}
                      >
                        <option value="unset">{inheritedText ? `Same as lower tier (${inheritedText})` : 'Not included'}</option>
                        <option value="number">Up to…</option>
                        <option value="unlimited">Unlimited</option>
                      </select>
                      {d.mode === 'number' && (
                        <input
                          aria-label={`${l.label} maximum`}
                          className={cn(input, 'w-24')}
                          inputMode="numeric"
                          value={d.n}
                          onChange={(e) => setLimits((cur) => ({ ...cur, [l.key]: { ...cur[l.key], n: e.target.value } }))}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </SectionCard>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => router.push('/admin/plans')}
              className="rounded-lg border px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover disabled:opacity-60"
            >
              {pending && <Loader2 size={15} className="animate-spin" aria-hidden />}
              {pending ? 'Saving…' : editing ? 'Save changes' : 'Create plan'}
            </button>
          </div>
        </div>

        <PlanPreview
          name={name}
          monthly={monthly}
          annual={annual}
          trialDays={Number(trialDays) || 0}
          isPopular={isPopular}
          description={description}
          highlights={cleanHighlights}
          ctaLabel={ctaLabel.trim()}
          heading={heading}
          inheritsFrom={inheritsFrom}
          tier={tier}
          universal={universal}
          draft={draft}
          nameOf={nameOf}
          draftId={plan?.id ?? '__draft__'}
        />
      </form>
    </div>
  )
}

function AnnualHint({ monthly, annual }: { monthly: string; annual: string }) {
  const m = Number(monthly)
  const a = Number(annual)
  if (!(m > 0) || !(a > 0)) return null
  const pct = Math.round((1 - a / (m * 12)) * 100)
  if (pct === 0) return null
  return (
    <p className={cn('mt-1 text-xs', pct > 0 ? 'text-success' : 'text-warning')}>
      {pct > 0 ? `Saves ${pct}% against paying monthly.` : `${Math.abs(pct)}% more than twelve monthly payments — check this price.`}
    </p>
  )
}

// ── preview ──────────────────────────────────────────────────────────────────

function PlanPreview({
  name,
  monthly,
  annual,
  trialDays,
  isPopular,
  description,
  highlights,
  ctaLabel,
  heading,
  inheritsFrom,
  tier,
  universal,
  draft,
  nameOf,
  draftId,
}: {
  description: string
  highlights: string[]
  ctaLabel: string
  heading: string
  inheritsFrom: string | null
  name: string
  monthly: string
  annual: string
  trialDays: number
  isPopular: boolean
  tier: number | null
  universal: string[]
  draft: ReturnType<typeof resolveEffective>
  nameOf: (id: string) => string
  draftId: string
}) {
  const universalKeys = FEATURES.filter((f) => draft.sources[f.key]?.kind === 'universal' && draft.entitlements[f.key] === true)
  const introduced = FEATURES.filter((f) => {
    const s = draft.sources[f.key]
    return draft.entitlements[f.key] === true && s?.kind === 'plan' && s.own
  })
  const inheritedGroups = new Map<string, FeatureDef[]>()
  for (const f of FEATURES) {
    const s = draft.sources[f.key]
    if (draft.entitlements[f.key] === true && s?.kind === 'plan' && !s.own) {
      inheritedGroups.set(s.planId, [...(inheritedGroups.get(s.planId) ?? []), f])
    }
  }
  const modulesIncluded = featuresByModule().filter((g) => g.features.some((f) => draft.entitlements[f.key] === true))
  const limitRows = LIMITS.filter((l) => l.key in draft.entitlements)

  return (
    <aside aria-label="Plan preview" className="space-y-3 lg:sticky lg:top-4">
      <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">How the plan card looks</p>
      <PlanPricingCard
        name={name}
        description={description}
        monthlyPrice={monthly || 0}
        annualPrice={annual || 0}
        popular={isPopular}
        inheritsFrom={inheritsFrom}
        heading={heading}
        bullets={highlights}
        footer={ctaLabel ? <PlanCardButton label={ctaLabel} popular={isPopular} /> : undefined}
        emptyText="Add points in “Plan card” to describe what this plan includes."
      />
      <details className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
        <summary className="cursor-pointer px-5 py-3 text-sm font-semibold">
          What access this plan grants
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {tier === null ? 'Standalone' : `Tier ${tier}`}
            {trialDays > 0 ? ` · ${trialDays}-day trial` : ''}
          </span>
        </summary>
        <div className="max-h-[calc(100vh-14rem)] space-y-5 overflow-y-auto px-5 py-4">
          {modulesIncluded.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Modules included</p>
              <p className="mt-1 text-sm">{modulesIncluded.map((g) => g.module.label).join(' · ')}</p>
            </div>
          )}

          {universalKeys.length > 0 && (
            <PreviewGroup title="Included for every plan" tone="universal" items={universalKeys.map((f) => f.label)} />
          )}
          {[...inheritedGroups].map(([planId, fs]) => (
            <PreviewGroup key={planId} title={`From ${nameOf(planId)}`} tone="inherited" items={fs.map((f) => f.label)} />
          ))}
          <PreviewGroup
            title={`New in ${name.trim() || 'this plan'}`}
            tone="own"
            items={introduced.map((f) => f.label)}
            empty="Nothing added yet. Tick features on the left."
          />

          <div>
            <p className="text-xs font-semibold text-muted-foreground">Limits</p>
            {limitRows.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">No limits set — these are not included.</p>
            ) : (
              <ul className="mt-1.5 space-y-1 text-sm">
                {limitRows.map((l) => {
                  const v = draft.entitlements[l.key]
                  const src = draft.sources[l.key]
                  const inherited = src?.kind === 'plan' && !src.own && src.planId !== draftId
                  return (
                    <li key={l.key} className="flex items-baseline justify-between gap-2">
                      <span>{l.label}</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        {v === null ? (
                          <>
                            <InfinityIcon size={14} aria-hidden /> Unlimited
                          </>
                        ) : (
                          String(v)
                        )}
                        {inherited && src?.kind === 'plan' && (
                          <span className="text-xs text-muted-foreground">· from {nameOf(src.planId)}</span>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </details>
      <p className="px-1 text-xs text-muted-foreground">
        {universal.length} universal feature{universal.length === 1 ? '' : 's'} apply to every plan. Preview only until you save.
      </p>
    </aside>
  )
}

function PreviewGroup({
  title,
  items,
  tone,
  empty,
}: {
  title: string
  items: string[]
  tone: 'universal' | 'inherited' | 'own'
  empty?: string
}) {
  if (items.length === 0 && !empty) return null
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {items.map((label) => (
            <li
              key={label}
              className={cn(
                'flex items-start gap-2 text-sm',
                tone === 'own' ? 'font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              <Check
                size={14}
                aria-hidden
                className={cn('mt-0.5 shrink-0', tone === 'own' ? 'text-primary' : tone === 'universal' ? 'text-sky-600' : 'text-muted-foreground/70')}
              />
              {label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
