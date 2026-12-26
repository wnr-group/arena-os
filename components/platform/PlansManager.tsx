'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Globe2,
  Layers,
  Link2,
  Pencil,
  Plus,
  Power,
  Puzzle,
  Trash2,
  X,
} from 'lucide-react'
import { removePlanEntitlement, setPlanActive, setPlanGateway } from '@/lib/actions/plans'
import { reorderPlanTiers } from '@/lib/actions/plan-catalogue'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/platform/ui/primitives'
import { PlanPricingCard } from '@/components/plans/PlanPricingCard'
import { money } from '@/lib/format'
import { cn } from '@/lib/utils/cn'
import {
  FEATURES,
  FEATURE_KEYS,
  LIMITS,
  LIMIT_KEYS,
  featureLabel,
  featuresByModule,
} from '@/lib/platform/features/registry'
import { resolveEffective, type EntitlementValue, type LadderPlan } from '@/lib/platform/features/resolve'

/**
 * Platform-admin plan catalogue (M16). The ladder and what each tier includes
 * are read here; plans are edited on their own page (PlanEditor) and the
 * universal list on /admin/plans/universal. The Razorpay mapping stays on the
 * card because it belongs to billing, not to what a plan includes.
 *
 * Every figure about what a plan includes is computed with the guard's own
 * resolver, so this page cannot disagree with enforcement.
 */

type Entitlement = { id: string; key: string; value: unknown }
type Plan = {
  id: string
  name: string
  code: string | null
  description: string | null
  tier: number | null
  isPopular: boolean
  highlights: string[]
  highlightsHeading: string | null
  trialDays: number
  sortOrder: number
  monthlyPrice: string
  annualPrice: string
  currency: string
  active: boolean
  /** PUBLIC references, not credentials. `plans.gateway` is deliberately not declared. */
  gatewayMonthlyPlanId: string | null
  gatewayAnnualPlanId: string | null
  subscriberCount: number
  liveSubscriberCount: number
  entitlements: Entitlement[]
}

const input =
  'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring'
const label = 'text-xs font-medium text-muted-foreground'

const BADGE_TONE = {
  ok: 'bg-emerald-500/15 text-emerald-700',
  partial: 'bg-amber-500/15 text-warning',
  none: 'bg-muted text-muted-foreground',
  brand: 'bg-primary/10 text-primary',
} as const

function Badge({ tone, children }: { tone: keyof typeof BADGE_TONE; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${BADGE_TONE[tone]}`}>
      {children}
    </span>
  )
}

function gatewayState(plan: Plan): { label: string; tone: 'ok' | 'partial' | 'none' } {
  const m = Boolean(plan.gatewayMonthlyPlanId)
  const a = Boolean(plan.gatewayAnnualPlanId)
  if (m && a) return { label: 'Monthly + yearly billing', tone: 'ok' }
  if (m) return { label: 'Monthly billing only', tone: 'partial' }
  if (a) return { label: 'Yearly billing only', tone: 'partial' }
  return { label: 'Not linked to Razorpay', tone: 'none' }
}

function annualSaving(monthly: string, annual: string): number | null {
  const m = Number(monthly)
  const a = Number(annual)
  if (!Number.isFinite(m) || !Number.isFinite(a) || m <= 0 || a <= 0) return null
  const pct = Math.round((1 - a / (m * 12)) * 100)
  return pct === 0 ? null : pct
}

const toLadder = (p: Plan): LadderPlan => ({
  id: p.id,
  tier: p.tier,
  entitlements: Object.fromEntries(p.entitlements.map((e) => [e.key, e.value as EntitlementValue])),
})

export function PlansManager({ plans, universal }: { plans: Plan[]; universal: string[] }) {
  const router = useRouter()
  const confirm = useConfirm()
  const [pending, start] = useTransition()

  const ladderPlans = useMemo(() => plans.filter((p) => p.tier !== null), [plans])
  const ladder = useMemo(() => plans.map(toLadder), [plans])
  const effective = useMemo(
    () =>
      new Map(
        plans.map((p) => [p.id, resolveEffective({ current: toLadder(p), ladder, universal }).entitlements] as const),
      ),
    [plans, ladder, universal],
  )
  const featureCount = (p: Plan) => FEATURES.filter((f) => effective.get(p.id)?.[f.key] === true).length

  function run(fn: () => Promise<{ error?: string }>, success?: string) {
    start(async () => {
      const r = await fn()
      if (r.error) {
        toast.error(r.error)
        return
      }
      if (success) toast.success(success)
      router.refresh()
    })
  }

  const move = (plan: Plan, dir: -1 | 1) => {
    const order = [...ladderPlans].sort((a, b) => a.tier! - b.tier! || a.name.localeCompare(b.name)).map((p) => p.id)
    const i = order.indexOf(plan.id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    run(() => reorderPlanTiers(order), 'Tier order updated')
  }

  const toggleActive = (plan: Plan) =>
    run(async () => {
      if (plan.active && plan.liveSubscriberCount > 0) {
        const ok = await confirm({
          title: `Retire ${plan.name}?`,
          description: `${plan.liveSubscriberCount} business${plan.liveSubscriberCount === 1 ? '' : 'es'} are on this plan. They keep everything it includes; it just stops being offered to new businesses.`,
          confirmText: 'Retire plan',
          variant: 'default',
        })
        if (!ok) return {}
      }
      return setPlanActive(plan.id, !plan.active)
    }, plan.active ? 'Plan retired' : 'Plan is on sale again')

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-[-0.03em]">Plans</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            {plans.length} plan{plans.length === 1 ? '' : 's'}. Each tier includes everything from the tiers below it, plus the
            universal features.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/plans/universal"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted"
          >
            <Globe2 size={15} aria-hidden /> Universal features
            <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">{universal.length}</span>
          </Link>
          <Link
            href="/admin/plans/addons"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted"
          >
            <Puzzle size={15} aria-hidden /> Add-on packs
          </Link>
          <Link
            href="/admin/plans/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover"
          >
            <Plus size={15} aria-hidden /> New plan
          </Link>
        </div>
      </div>

      {plans.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Layers}
            title="No plans yet"
            description="Create your first plan, then add higher tiers that build on it."
            action={
              <Link href="/admin/plans/new" className="text-sm font-semibold text-primary hover:underline">
                Create a plan
              </Link>
            }
          />
        </div>
      ) : (
        <div className="mt-6 grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => {
            const onLadder = ladderPlans
              .slice()
              .sort((a, b) => a.tier! - b.tier! || a.name.localeCompare(b.name))
            const idx = onLadder.findIndex((p) => p.id === plan.id)
            return (
              <PlanCard
                key={plan.id}
                plan={plan}
                pending={pending}
                featureCount={featureCount(plan)}
                inheritsFrom={
                  plan.tier === null
                    ? null
                    : (plans.filter((p) => p.tier !== null && p.tier < plan.tier!).sort((a, b) => b.tier! - a.tier!)[0]?.name ?? null)
                }
                canMoveUp={idx > 0}
                canMoveDown={idx >= 0 && idx < onLadder.length - 1}
                onMove={(d) => move(plan, d)}
                onToggleActive={() => toggleActive(plan)}
                onRemoveEntitlement={(id) => run(() => removePlanEntitlement(id), 'Removed')}
                onSaveGateway={(v) => run(() => setPlanGateway(plan.id, v), 'Razorpay link saved')}
              />
            )
          })}
        </div>
      )}

      <PlanComparison plans={plans} effective={effective} />
    </div>
  )
}

/** Entitlement rows the catalogue does not manage (an operator-added key). */
function isUnmanaged(key: string) {
  return !FEATURE_KEYS.includes(key) && !LIMIT_KEYS.includes(key)
}

function PlanCard({
  plan,
  pending,
  featureCount,
  inheritsFrom,
  canMoveUp,
  canMoveDown,
  onMove,
  onToggleActive,
  onRemoveEntitlement,
  onSaveGateway,
}: {
  plan: Plan
  pending: boolean
  featureCount: number
  inheritsFrom: string | null
  canMoveUp: boolean
  canMoveDown: boolean
  onMove: (dir: -1 | 1) => void
  onToggleActive: () => void
  onRemoveEntitlement: (id: string) => void
  onSaveGateway: (v: { gatewayMonthlyPlanId: string; gatewayAnnualPlanId: string }) => void
}) {
  const [gwMonthly, setGwMonthly] = useState(plan.gatewayMonthlyPlanId ?? '')
  const [gwAnnual, setGwAnnual] = useState(plan.gatewayAnnualPlanId ?? '')
  const [billingOpen, setBillingOpen] = useState(false)
  const gatewayDirty =
    gwMonthly !== (plan.gatewayMonthlyPlanId ?? '') || gwAnnual !== (plan.gatewayAnnualPlanId ?? '')
  const gw = gatewayState(plan)
  const saving = annualSaving(plan.monthlyPrice, plan.annualPrice)
  const unmanaged = plan.entitlements.filter((e) => isUnmanaged(e.key))

  return (
    <PlanPricingCard
      name={plan.name}
      description={plan.description}
      monthlyPrice={plan.monthlyPrice}
      annualPrice={plan.annualPrice}
      currency={plan.currency}
      popular={plan.isPopular}
      inheritsFrom={inheritsFrom}
      heading={plan.highlightsHeading}
      bullets={plan.highlights}
      emptyText="No card points yet. Open Edit to add the plain-language points customers read."
      className={cn(!plan.active && 'border-dashed opacity-90')}
      footer={
        <div className={cn('space-y-3 border-t pt-4 text-sm', plan.isPopular ? 'border-white/15' : 'border-border-strong')}>
          <div className="flex flex-wrap items-center gap-1.5">
            {plan.active ? <Badge tone="ok">On sale</Badge> : <Badge tone="none">Retired</Badge>}
            <Badge tone="none">{plan.tier === null ? 'Standalone' : `Tier ${plan.tier}`}</Badge>
            {saving !== null && saving > 0 && <Badge tone="ok">save {saving}%</Badge>}
            {saving !== null && saving < 0 && <Badge tone="partial">{Math.abs(saving)}% MORE than monthly</Badge>}
          </div>
          <p className={cn('text-xs', plan.isPopular ? 'text-white/70' : 'text-muted-foreground')}>
            {plan.liveSubscriberCount} active business{plan.liveSubscriberCount === 1 ? '' : 'es'}
            {plan.subscriberCount > plan.liveSubscriberCount ? ` · ${plan.subscriberCount} ever` : ''} · {featureCount} of {FEATURES.length} features
            {plan.trialDays > 0 ? ` · ${plan.trialDays}-day trial` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/plans/${plan.id}`}
              className={cn(
                'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors',
                plan.isPopular ? 'border-[#e3b565] bg-[#e3b565] text-[#34122a] hover:bg-[#d9a94f]' : 'bg-card hover:bg-muted',
              )}
            >
              <Pencil size={14} aria-hidden /> Edit plan
            </Link>
            {plan.tier !== null && (
              <div
                className={cn('flex overflow-hidden rounded-lg border', plan.isPopular ? 'border-white/25 bg-white/10 text-white' : 'bg-card')}
                role="group"
                aria-label={`Move ${plan.name} in the tier order`}
              >
                <button type="button" disabled={pending || !canMoveUp} onClick={() => onMove(-1)} aria-label="Move to a lower tier" className="px-2 py-2 hover:bg-black/5 disabled:opacity-30">
                  <ArrowUp size={15} />
                </button>
                <button type="button" disabled={pending || !canMoveDown} onClick={() => onMove(1)} aria-label="Move to a higher tier" className="border-l border-inherit px-2 py-2 hover:bg-black/5 disabled:opacity-30">
                  <ArrowDown size={15} />
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={onToggleActive}
              title={plan.active ? 'Stop offering this plan' : 'Offer this plan again'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-40',
                plan.isPopular ? 'border-white/25 bg-white/10 text-white hover:bg-white/20' : 'bg-card hover:bg-muted',
              )}
            >
              <Power size={14} aria-hidden /> {plan.active ? 'Retire' : 'Reinstate'}
            </button>
          </div>

          {unmanaged.length > 0 && (
            <div className={cn('rounded-lg px-3 py-2', plan.isPopular ? 'bg-white/10' : 'bg-muted/50')}>
              <p className="text-xs font-medium opacity-80">Other settings on this plan</p>
              <ul className="mt-1 space-y-1">
                {unmanaged.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 text-xs">
                    <span>
                      {featureLabel(e.key)} · {String(e.value)}
                    </span>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => onRemoveEntitlement(e.id)}
                      aria-label={`Remove ${featureLabel(e.key)}`}
                      className="rounded p-1 opacity-70 hover:bg-destructive/10 hover:text-destructive hover:opacity-100 disabled:opacity-40"
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={() => setBillingOpen((v) => !v)}
              aria-expanded={billingOpen}
              className="inline-flex items-center gap-2 text-xs font-medium opacity-80 transition-opacity hover:opacity-100"
            >
              <Link2 size={13} aria-hidden /> Razorpay billing · <Badge tone={gw.tone}>{gw.label}</Badge>
            </button>
            {billingOpen && (
              <div className="mt-3 rounded-lg bg-card p-3 text-foreground">
                <div className="grid gap-2">
                  <div>
                    <label className={label}>Monthly plan ID</label>
                    <input className={input} value={gwMonthly} onChange={(e) => setGwMonthly(e.target.value)} placeholder="plan_…" spellCheck={false} />
                  </div>
                  <div>
                    <label className={label}>Yearly plan ID</label>
                    <input className={input} value={gwAnnual} onChange={(e) => setGwAnnual(e.target.value)} placeholder="plan_…" spellCheck={false} />
                  </div>
                  <button
                    type="button"
                    disabled={pending || !gatewayDirty}
                    onClick={() => onSaveGateway({ gatewayMonthlyPlanId: gwMonthly, gatewayAnnualPlanId: gwAnnual })}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted disabled:opacity-40"
                  >
                    <Check size={15} aria-hidden /> Link
                  </button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {plan.gatewayMonthlyPlanId || plan.gatewayAnnualPlanId
                    ? 'Businesses can subscribe on the periods linked above. The price is checked against this catalogue before any subscription is created.'
                    : 'Not connected — no business can subscribe to this plan yet. An operator can still assign it by hand.'}
                </p>
              </div>
            )}
          </div>
        </div>
      }
    />
  )
}

/**
 * Every sellable plan side by side, by what it EFFECTIVELY includes (inherited
 * and universal counted). Read-only: editing happens on the plan's own page.
 */
const COMPARE_LIMIT = 6

function PlanComparison({
  plans,
  effective,
}: {
  plans: Plan[]
  effective: Map<string, Record<string, EntitlementValue>>
}) {
  const shown = plans
    .filter((p) => p.active)
    .sort((a, b) => (a.tier ?? Infinity) - (b.tier ?? Infinity) || Number(a.monthlyPrice) - Number(b.monthlyPrice))
    .slice(0, COMPARE_LIMIT)
  if (shown.length < 2) return null
  const hidden = plans.filter((p) => p.active).length - shown.length

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border bg-card">
      <h2 className="border-b px-5 py-3.5 text-sm font-bold tracking-tight">
        Compare plans
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          What each plan includes after inheritance and universal features.
        </span>
      </h2>
      <div className="w-full overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/60 text-left text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-bold">Feature</th>
              {shown.map((p) => (
                <th key={p.id} scope="col" className="whitespace-nowrap px-4 py-2 text-center font-medium">
                  {p.name}
                  <span className="block font-normal normal-case tabular-nums tracking-normal">{money(p.currency, p.monthlyPrice)}/mo</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {featuresByModule().map(({ module, features }) => (
              <ModuleRows key={module.id} title={module.label} features={features.map((f) => ({ key: f.key, label: f.label }))} shown={shown} effective={effective} />
            ))}
            <tr className="border-t bg-muted/30">
              <th scope="rowgroup" colSpan={shown.length + 1} className="px-5 py-2 text-left text-xs font-semibold text-muted-foreground">
                Limits
              </th>
            </tr>
            {LIMITS.map((l) => (
              <tr key={l.key} className="border-t">
                <td className="px-5 py-2">{l.label}</td>
                {shown.map((p) => {
                  const v = effective.get(p.id)?.[l.key]
                  return (
                    <td key={p.id} className="px-4 py-2 text-center tabular-nums">
                      {l.key in (effective.get(p.id) ?? {}) ? (v === null ? 'Unlimited' : String(v)) : <span className="text-muted-foreground/50">—</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          {hidden} more plan{hidden === 1 ? '' : 's'} on sale not shown. A comparison stops being readable past {COMPARE_LIMIT} columns.
        </p>
      )}
    </section>
  )
}

function ModuleRows({
  title,
  features,
  shown,
  effective,
}: {
  title: string
  features: { key: string; label: string }[]
  shown: Plan[]
  effective: Map<string, Record<string, EntitlementValue>>
}) {
  return (
    <>
      <tr className="border-t bg-muted/30">
        <th scope="rowgroup" colSpan={shown.length + 1} className="px-5 py-2 text-left text-xs font-semibold text-muted-foreground">
          {title}
        </th>
      </tr>
      {features.map((f) => (
        <tr key={f.key} className="border-t">
          <td className="px-5 py-2">{f.label}</td>
          {shown.map((p) => {
            const on = effective.get(p.id)?.[f.key] === true
            return (
              <td key={p.id} className="px-4 py-2 text-center">
                {on ? <Check size={16} className="mx-auto text-success" aria-hidden /> : <X size={14} className="mx-auto text-muted-foreground/40" aria-hidden />}
                <span className="sr-only">{on ? 'Included' : 'Not included'}</span>
              </td>
            )
          })}
        </tr>
      ))}
    </>
  )
}
