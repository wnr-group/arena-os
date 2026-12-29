import 'server-only'
import { cache } from 'react'
import { asc, eq, isNotNull } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { planEntitlements, plans, universalEntitlements } from '@/db/schema'
import type { EntitlementValue, LadderPlan } from './resolve'

/**
 * The platform-wide half of entitlement resolution: every plan on the ladder
 * with its rows, and the universal list.
 *
 * ── Why the owner connection ────────────────────────────────────────────────
 * Inheritance reads plans the tenant does NOT subscribe to (the lower tiers),
 * and RLS on `plans` only lets a tenant see its own. This is catalogue data
 * with no tenant_id, and the plan to inherit from is chosen by tier from a
 * subscription row that was already read under the caller's own RLS scope —
 * never from input — so no tenant data can be reached through it. The same
 * reasoning as hasPublicEntitlement().
 *
 * ── Caching, and why it is only per request ─────────────────────────────────
 * Memoised with React `cache()` — for the life of ONE request, like
 * getEntitlements(). Two queries serve every guard call in a render, and an
 * admin edit is visible to the very next request, anywhere, with no
 * invalidation step that could be forgotten or fail to reach another instance.
 * A cross-request cache (unstable_cache, an in-process Map) would make the
 * catalogue cheaper and the guard WRONG for however long it lingered: a module
 * removed from a plan would keep working. Entitlement correctness is worth two
 * small indexed reads per request.
 *
 * Retired plans stay on the ladder: a business on a higher tier must keep what
 * a lower tier granted even after that lower plan is retired from sale.
 */
export type CatalogueSnapshot = { ladder: LadderPlan[]; universal: string[] }

/**
 * Uncached read over any connection. The admin write paths call this inside
 * their own transaction so validation sees the edit they are about to commit.
 */
export async function readCatalogue(db: DB): Promise<CatalogueSnapshot> {
  // Sequential: `db` may be a transaction client, which cannot run two
  // queries at once.
  const rows = await db
      .select({
        id: plans.id,
        tier: plans.tier,
        key: planEntitlements.key,
        value: planEntitlements.value,
      })
      .from(plans)
      .leftJoin(planEntitlements, eq(planEntitlements.planId, plans.id))
      .where(isNotNull(plans.tier))
      .orderBy(asc(plans.tier))
  const universalRows = await db.select({ key: universalEntitlements.key }).from(universalEntitlements)

  const byId = new Map<string, LadderPlan>()
  for (const r of rows) {
    let p = byId.get(r.id)
    if (!p) {
      p = { id: r.id, tier: r.tier, entitlements: {} }
      byId.set(r.id, p)
    }
    if (r.key !== null) p.entitlements[r.key] = r.value as EntitlementValue
  }

  return { ladder: [...byId.values()], universal: universalRows.map((u) => u.key) }
}

export const loadCatalogueSnapshot = cache(() => readCatalogue(ownerDb))
