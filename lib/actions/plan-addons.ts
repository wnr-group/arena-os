'use server'

import { revalidatePath } from 'next/cache'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { ownerDb } from '@/db'
import { planAddonInclusions, planAddons } from '@/db/schema'
import { PlatformError, requirePlatformAdmin } from '@/lib/platform/guard'
import { pgError, zodErrorMessage } from '@/lib/utils/errors'

/**
 * Platform-admin writes for the add-on packs under the pricing cards. Same shape
 * as lib/actions/plan-catalogue.ts: every export starts with
 * requirePlatformAdmin() and writes through the owner connection, the only role
 * with write grants on these tables. Display only — nothing here touches a
 * tenant, a subscription or an entitlement.
 */

type Result = { error?: string }

function fail(e: unknown): Result {
  if (e instanceof PlatformError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const { code } = pgError(e)
  if (code === '23503') return { error: 'One of the selected plans no longer exists. Reload the page.' }
  if (code === '23514') return { error: 'One of the values is outside what is allowed.' }
  console.error('[plan-addons] action failed:', e)
  return { error: 'Something went wrong. Please try again.' }
}

function revalidate() {
  revalidatePath('/admin/plans/addons')
  revalidatePath('/') // public pricing section
}

const addonInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Pack name is required').max(60, 'Keep the name under 60 characters'),
  description: z
    .string()
    .trim()
    .max(240, 'Keep "what\'s included" under 240 characters')
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null)),
  monthlyPrice: z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter an amount like 299 or 299.00'),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  active: z.boolean().default(true),
  includedPlanIds: z.array(z.string().uuid()).max(50).default([]),
})

export type SaveAddonInput = z.input<typeof addonInput>

/** Create or update a pack and the plans that bundle it, atomically. */
export async function saveAddon(input: SaveAddonInput): Promise<Result & { id?: string }> {
  try {
    await requirePlatformAdmin()
    const v = addonInput.parse(input)
    const included = [...new Set(v.includedPlanIds)]

    const id = await ownerDb.transaction(async (tx) => {
      const fields = {
        name: v.name,
        description: v.description,
        monthlyPrice: v.monthlyPrice,
        currency: v.currency,
        active: v.active,
        updatedAt: new Date(),
      }
      let addonId: string
      if (v.id) {
        const updated = await tx.update(planAddons).set(fields).where(eq(planAddons.id, v.id)).returning({ id: planAddons.id })
        if (updated.length === 0) throw new PlatformError('That add-on no longer exists.')
        addonId = v.id
      } else {
        // New packs go to the end of the list.
        const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${planAddons.sortOrder}), 0) + 1` }).from(planAddons)
        const [row] = await tx.insert(planAddons).values({ ...fields, sortOrder: next }).returning({ id: planAddons.id })
        addonId = row.id
      }

      await tx.delete(planAddonInclusions).where(eq(planAddonInclusions.addonId, addonId))
      if (included.length > 0) {
        await tx.insert(planAddonInclusions).values(included.map((planId) => ({ addonId, planId })))
      }
      return addonId
    })

    revalidate()
    return { id }
  } catch (e) {
    return fail(e)
  }
}

export async function deleteAddon(id: string): Promise<Result> {
  try {
    await requirePlatformAdmin()
    await ownerDb.delete(planAddons).where(eq(planAddons.id, z.string().uuid().parse(id)))
    revalidate()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function setAddonActive(id: string, active: boolean): Promise<Result> {
  try {
    await requirePlatformAdmin()
    await ownerDb
      .update(planAddons)
      .set({ active, updatedAt: new Date() })
      .where(eq(planAddons.id, z.string().uuid().parse(id)))
    revalidate()
    return {}
  } catch (e) {
    return fail(e)
  }
}

/** Set the display order. `orderedIds` is the COMPLETE list; a stale one is refused. */
export async function reorderAddons(orderedIds: string[]): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const ids = z.array(z.string().uuid()).max(200).parse(orderedIds)
    await ownerDb.transaction(async (tx) => {
      const current = await tx.select({ id: planAddons.id }).from(planAddons)
      if (current.length !== ids.length || !current.every((c) => ids.includes(c.id))) {
        throw new PlatformError('The add-ons changed while you were editing. Reload the page and try again.')
      }
      for (const [i, id] of ids.entries()) {
        await tx.update(planAddons).set({ sortOrder: i + 1 }).where(eq(planAddons.id, id))
      }
    })
    revalidate()
    return {}
  } catch (e) {
    return fail(e)
  }
}
