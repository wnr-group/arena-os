'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { setUniversalFeatures } from '@/lib/actions/plan-catalogue'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { PageHeader, SectionCard } from '@/components/platform/ui/primitives'
import { FEATURES, FEATURE_KEYS, featureLabel, requiredKeys, type FeatureDef } from '@/lib/platform/features/registry'
import { grantedModules, resolveEffective, type EntitlementValue, type LadderPlan } from '@/lib/platform/features/resolve'
import { FeaturePicker, type RowState } from './FeaturePicker'

type PlanRow = {
  id: string
  name: string
  tier: number | null
  liveSubscriberCount: number
  entitlements: { key: string; value: unknown }[]
}

const toLadder = (p: PlanRow): LadderPlan => ({
  id: p.id,
  tier: p.tier,
  entitlements: Object.fromEntries(p.entitlements.map((e) => [e.key, e.value as EntitlementValue])),
})

/**
 * The universal list: features every live subscription receives, whatever its
 * plan. Kept apart from plan editing on purpose — a feature here is never
 * ticked on a plan, so one decision lives in exactly one place.
 */
export function UniversalFeaturesEditor({ initial, plans }: { initial: string[]; plans: PlanRow[] }) {
  const router = useRouter()
  const confirm = useConfirm()
  const [pending, start] = useTransition()
  const [selected, setSelected] = useState(() => new Set(initial.filter((k) => FEATURE_KEYS.includes(k))))
  const [error, setError] = useState<string | null>(null)

  const dirty = useMemo(() => {
    const was = new Set(initial.filter((k) => FEATURE_KEYS.includes(k)))
    return was.size !== selected.size || [...selected].some((k) => !was.has(k))
  }, [initial, selected])

  const usedOnPlans = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const p of plans) {
      for (const e of p.entitlements) {
        if (e.value === true) map.set(e.key, [...(map.get(e.key) ?? []), p.name])
      }
    }
    return map
  }, [plans])

  const rowState = (f: FeatureDef): RowState => {
    const on = usedOnPlans.get(f.key)
    return {
      checked: selected.has(f.key),
      locked: false,
      note: !selected.has(f.key) && on ? `Currently on ${on.length} plan${on.length === 1 ? '' : 's'}` : undefined,
      tone: 'universal',
    }
  }

  const toggle = (f: FeatureDef) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(f.key)) {
        next.delete(f.key)
        const dependants = FEATURES.filter((d) => next.has(d.key) && requiredKeys(d.key).includes(f.key))
        dependants.forEach((d) => next.delete(d.key))
        if (dependants.length > 0) toast.info(`Also removed ${dependants.map((d) => d.label).join(', ')}, which needs ${f.label}.`)
      } else {
        next.add(f.key)
        const missing = requiredKeys(f.key).filter((r) => !next.has(r))
        missing.forEach((r) => next.add(r))
        if (missing.length > 0) toast.info(`Also added ${missing.map(featureLabel).join(', ')}, which ${f.label} needs.`)
      }
      return next
    })

  const setMany = (features: FeatureDef[], on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur)
      for (const f of features) {
        if (on) {
          next.add(f.key)
          requiredKeys(f.key).forEach((r) => next.add(r))
        } else next.delete(f.key)
      }
      for (const d of FEATURES) if (next.has(d.key) && requiredKeys(d.key).some((r) => !next.has(r))) next.delete(d.key)
      return next
    })

  const save = () => {
    setError(null)
    start(async () => {
      // Who loses something today? Resolve every plan with the old and new list.
      const ladder = plans.map(toLadder)
      const lost = new Set<string>()
      let businesses = 0
      for (const p of plans) {
        if (p.liveSubscriberCount === 0) continue
        const before = grantedModules(resolveEffective({ current: toLadder(p), ladder, universal: initial }).entitlements)
        const after = grantedModules(resolveEffective({ current: toLadder(p), ladder, universal: [...selected] }).entitlements)
        const gone = [...before].filter((k) => !after.has(k))
        if (gone.length > 0) {
          businesses += p.liveSubscriberCount
          gone.forEach((k) => lost.add(k))
        }
      }
      if (lost.size > 0) {
        const ok = await confirm({
          title: 'Some businesses will lose features',
          description: `${businesses} business${businesses === 1 ? '' : 'es'} on plans that do not include ${[...lost].map(featureLabel).join(', ')} will lose access the next time they load a page. Their data is kept, and access returns if you add the feature back.`,
          confirmText: 'Save changes',
          variant: 'destructive',
        })
        if (!ok) return
      }
      const res = await setUniversalFeatures([...selected])
      if (res.error) {
        setError(res.error)
        toast.error(res.error)
        return
      }
      toast.success('Universal features saved')
      router.refresh()
    })
  }

  return (
    <div>
      <PageHeader
        back={{ href: '/admin/plans', label: 'All plans' }}
        title="Universal features"
        description="Features every business receives, whatever plan it is on. They apply to any live subscription and never to a cancelled, expired or lapsed one. You don't tick them again on each plan."
        actions={
          <button
            type="button"
            onClick={save}
            disabled={pending || !dirty}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover disabled:opacity-50"
          >
            {pending && <Loader2 size={15} className="animate-spin" aria-hidden />}
            {pending ? 'Saving…' : 'Save changes'}
          </button>
        }
      />
      {error && (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <SectionCard title="Choose the universal features">
        <div className="p-5">
          <FeaturePicker
            rowState={rowState}
            onToggle={toggle}
            onSetMany={setMany}
            onClear={() => setSelected(new Set())}
            clearLabel="Remove all"
            selectedLabel={
              <>
                <span className="font-medium text-foreground">{selected.size}</span> of {FEATURES.length} features are universal
              </>
            }
          />
        </div>
      </SectionCard>
      <p className="mt-3 text-xs text-muted-foreground">
        Core areas like bookings, customers, the menu, billing and your business profile are part of every account and are not listed here.
      </p>
    </div>
  )
}
