import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { ownerDb, withPublicApp } from '@/db'
import { planAddonInclusions, planAddons, plans } from '@/db/schema'
import { requirePlatformAdmin } from '../guard'

/**
 * The "Optional Modular Add-Ons" packs under the pricing cards. Display only:
 * nothing here authorises or prices anything.
 *
 * Two readers, same split as plans/public.ts vs plans/data.ts: the public one
 * runs on the restricted app connection (RLS reduces it to active packs), the
 * admin one runs on the owner connection and guards itself.
 */

export type PublicAddon = {
  id: string
  name: string
  description: string | null
  /** numeric(10,2) as a string, never a float. */
  monthlyPrice: string
  currency: string
  /** Ids of the plans that bundle this pack at no extra cost. */
  includedPlanIds: string[]
}

export type AdminAddon = PublicAddon & { active: boolean; sortOrder: number }

export async function listPublicAddons(): Promise<PublicAddon[]> {
  return withPublicApp(async (tx) => {
    const rows = await tx
      .select({
        id: planAddons.id,
        name: planAddons.name,
        description: planAddons.description,
        monthlyPrice: planAddons.monthlyPrice,
        currency: planAddons.currency,
      })
      .from(planAddons)
      .where(eq(planAddons.active, true))
      .orderBy(asc(planAddons.sortOrder), asc(planAddons.name))
    if (rows.length === 0) return []

    const links = await tx.select().from(planAddonInclusions)
    return rows.map((r) => ({
      ...r,
      includedPlanIds: links.filter((l) => l.addonId === r.id).map((l) => l.planId),
    }))
  })
}

export async function listAdminAddons(): Promise<AdminAddon[]> {
  await requirePlatformAdmin()
  const rows = await ownerDb
    .select()
    .from(planAddons)
    .orderBy(asc(planAddons.sortOrder), asc(planAddons.name))
  const links = await ownerDb.select().from(planAddonInclusions)
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    monthlyPrice: r.monthlyPrice,
    currency: r.currency,
    active: r.active,
    sortOrder: r.sortOrder,
    includedPlanIds: links.filter((l) => l.addonId === r.id).map((l) => l.planId),
  }))
}

/** Plans an admin can tick as "bundles this pack", lowest tier first. */
export async function listAddonPlanChoices(): Promise<{ id: string; name: string; active: boolean }[]> {
  await requirePlatformAdmin()
  const rows = await ownerDb
    .select({ id: plans.id, name: plans.name, active: plans.active, tier: plans.tier, price: plans.monthlyPrice })
    .from(plans)
  return rows
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        (a.tier ?? Infinity) - (b.tier ?? Infinity) ||
        Number(a.price) - Number(b.price),
    )
    .map(({ id, name, active }) => ({ id, name, active }))
}
