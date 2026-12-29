import 'server-only'
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { ownerDb } from '@/db'
import { plans } from '@/db/schema'
import { getEntitlements } from '@/lib/platform/entitlements'
import type { ActiveContext } from '@/lib/tenant/context'
import { loadCatalogueSnapshot } from './catalogue'
import { getFeature, getFeatureModule, featureLabel } from './registry'
import { resolveEffective } from './resolve'

/**
 * What the restricted-access page needs to say: what the feature is, whether
 * the workspace has a plan at all, and the lowest plan on sale that includes it.
 *
 * "Lowest plan" is by tier, then price — never by name. Presentation only; the
 * answer to "may they use it" is the guard's, asked again by the page.
 */
export type UpgradeInfo = {
  key: string
  label: string
  description: string | null
  group: string | null
  alreadyEntitled: boolean
  currentPlanName: string | null
  hasLivePlan: boolean
  unlockedBy: { name: string; monthlyPrice: string; annualPrice: string; currency: string } | null
}

export async function getUpgradeInfo(ctx: ActiveContext, key: string): Promise<UpgradeInfo> {
  const [entitled, snapshot, sellable] = await Promise.all([
    getEntitlements(ctx),
    loadCatalogueSnapshot(),
    ownerDb
      .select({
        id: plans.id,
        name: plans.name,
        monthlyPrice: plans.monthlyPrice,
        annualPrice: plans.annualPrice,
        currency: plans.currency,
      })
      .from(plans)
      .where(and(eq(plans.active, true), isNotNull(plans.tier)))
      .orderBy(asc(plans.tier), asc(plans.monthlyPrice)),
  ])

  const def = getFeature(key)
  const unlockedBy =
    sellable.find((p) => {
      const current = snapshot.ladder.find((l) => l.id === p.id)
      if (!current) return false
      return (
        resolveEffective({ current, ladder: snapshot.ladder, universal: snapshot.universal }).entitlements[key] ===
        true
      )
    }) ?? null

  return {
    key,
    label: featureLabel(key),
    description: def?.description ?? null,
    group: def ? (getFeatureModule(def.module)?.label ?? null) : null,
    alreadyEntitled: entitled.entitlements[key] === true,
    currentPlanName: entitled.plan?.name ?? null,
    hasLivePlan: entitled.plan !== null,
    unlockedBy: unlockedBy && {
      name: unlockedBy.name,
      monthlyPrice: unlockedBy.monthlyPrice,
      annualPrice: unlockedBy.annualPrice,
      currency: unlockedBy.currency,
    },
  }
}
