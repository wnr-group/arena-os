'use server'

import { revalidatePath } from 'next/cache'
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { ownerDb, type DB } from '@/db'
import { planEntitlements, plans, universalEntitlements } from '@/db/schema'
import { PlatformError, requirePlatformAdmin } from '@/lib/platform/guard'
import { readCatalogue } from '@/lib/platform/features/catalogue'
import {
  FEATURE_KEYS,
  LIMIT_KEYS,
  featureLabel,
  unmetDependencies,
} from '@/lib/platform/features/registry'
import {
  grantedModules,
  resolveEffective,
  type EntitlementValue,
  type LadderPlan,
} from '@/lib/platform/features/resolve'
import { pgError, zodErrorMessage } from '@/lib/utils/errors'

/**
 * Platform-admin writes for the feature catalogue: save a whole plan (details,
 * tier, features, limits) in one transaction, set the universal list, and
 * reorder the tier ladder.
 *
 * Same security shape as lib/actions/plans.ts — every export starts with
 * requirePlatformAdmin() and writes through the owner connection, the only role
 * with write grants on these tables.
 *
 * ── What these actions guarantee ────────────────────────────────────────────
 * * One transaction per call, serialised against every other catalogue edit by
 *   an advisory lock, so two admins cannot interleave a reorder and a save.
 * * Only registry keys are managed. Rows for a key this build does not know
 *   (an operator-added entitlement) are never touched.
 * * After the write, EVERY plan's effective set is re-resolved and any unmet
 *   dependency (see `requires` in the registry) aborts and rolls back the whole
 *   edit — including the one an edit to a LOWER tier would cause in a plan
 *   above it.
 * * Nothing here touches a tenant's data or its subscription. A tenant's
 *   access is recomputed from these rows on its next request.
 */

type Result = { error?: string }

class CatalogueError extends Error {}

const CATALOGUE_LOCK = 'arena-os:plan-catalogue'

function fail(e: unknown): Result {
  if (e instanceof PlatformError || e instanceof CatalogueError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const { code, constraint } = pgError(e)
  if (code === '23505') {
    if (constraint === 'idx_plans_code') return { error: 'That plan code is already in use.' }
    return { error: 'A plan with that name already exists.' }
  }
  if (code === '23514') return { error: 'One of the values is outside what is allowed.' }
  console.error('[plan-catalogue] action failed:', e)
  return { error: 'Something went wrong. Please try again.' }
}

const money = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter an amount like 2999 or 2999.00')

const limitValue = z.union([z.number().int().min(0).max(1_000_000), z.null()])

const savePlanInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Plan name is required').max(60),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,39}$/, 'Plan code: lowercase letters, numbers and _, starting with a letter')
    .optional(),
  description: z.string().trim().max(200, 'Keep the description under 200 characters').nullable().default(null),
  monthlyPrice: money,
  annualPrice: money,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  trialDays: z.number().int().min(0).max(365),
  /** Null = off the ladder (inherits nothing, inherited by nothing). */
  tier: z.number().int().min(1).max(99).nullable(),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isPopular: z.boolean().default(false),
  /** Card bullet points: plain sentences, descriptive only. */
  highlights: z
    .array(z.string().trim().min(1, 'A card point cannot be empty').max(200, 'Keep each card point under 200 characters'))
    .default([]),
  /** Heading above the card points. Empty = the automatic "Everything in X, plus". */
  highlightsHeading: z.string().trim().max(60, 'Keep the heading under 60 characters').nullable().default(null).transform((v) => (v ? v : null)),
  /** Action button on the plan card. No label = no button; no link = the signup page for this plan. */
  ctaLabel: z.string().trim().max(40, 'Keep the button text under 40 characters').nullable().default(null).transform((v) => (v ? v : null)),
  ctaUrl: z
    .string()
    .trim()
    .max(300, 'That link is too long')
    .regex(/^(\/($|[^/\s]\S*)|https?:\/\/\S+|mailto:\S+|tel:\S+)$/i, 'Use a page on this site (like /signup), a full https:// link, mailto: or tel:')
    .nullable()
    .or(z.literal(''))
    .default(null)
    .transform((v) => (v ? v : null)),
  active: z.boolean().default(true),
  /** Module keys THIS plan introduces. Inherited and universal ones are not sent. */
  features: z.array(z.string()).max(200),
  /** Absent key = the plan says nothing about it. */
  limits: z.record(z.string(), limitValue),
})

export type SavePlanInput = z.input<typeof savePlanInput>

const codeFromName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[^a-z]+/, 'plan_')
    .slice(0, 40)

/** A code from the name, made unique ("pro", "pro_2", …). Never shown to anyone. */
async function uniqueCode(tx: DB, name: string): Promise<string> {
  const base = codeFromName(name) || 'plan'
  const taken = new Set(
    (await tx.select({ code: plans.code }).from(plans)).map((r) => r.code).filter((c): c is string => c !== null),
  )
  let code = base
  for (let n = 2; taken.has(code); n++) code = `${base.slice(0, 36)}_${n}`
  return code
}

const jsonValue = (v: number | null): number | ReturnType<typeof sql> => (v === null ? sql`'null'::jsonb` : v)

/**
 * Re-resolve every plan against the post-edit catalogue and refuse if any
 * plan's effective modules include one whose prerequisite is missing.
 */
async function assertDependenciesHold(tx: DB, extra?: LadderPlan) {
  const { ladder, universal } = await readCatalogue(tx)
  const all = extra && !ladder.some((p) => p.id === extra.id) ? [...ladder, extra] : ladder
  for (const current of all) {
    const { entitlements } = resolveEffective({ current, ladder, universal })
    const problems = unmetDependencies(grantedModules(entitlements))
    if (problems.length > 0) {
      const p = problems[0]
      const [plan] = await tx.select({ name: plans.name }).from(plans).where(eq(plans.id, current.id))
      throw new CatalogueError(
        `${plan?.name ?? 'A plan'} would include ${featureLabel(p.key)} without ${p.missing.map(featureLabel).join(' and ')}, which it needs. Add ${p.missing.length === 1 ? 'it' : 'them'} to this plan, a lower tier, or the universal features first.`,
      )
    }
  }
}

async function lockCatalogue(tx: DB) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${CATALOGUE_LOCK}, 0))`)
}

function revalidateCatalogue() {
  revalidatePath('/admin/plans')
  revalidatePath('/') // public pricing cards
}

/** Create or update a plan, its tier, its features and its limits — atomically. */
export async function savePlan(input: SavePlanInput): Promise<Result & { id?: string }> {
  try {
    await requirePlatformAdmin()
    const v = savePlanInput.parse(input)

    const unknownFeature = v.features.find((k) => !FEATURE_KEYS.includes(k))
    if (unknownFeature) throw new CatalogueError('One of the selected features no longer exists. Reload the page.')
    const unknownLimit = Object.keys(v.limits).find((k) => !LIMIT_KEYS.includes(k))
    if (unknownLimit) throw new CatalogueError('One of the limits no longer exists. Reload the page.')

    const id = await ownerDb.transaction(async (tx) => {
      await lockCatalogue(tx)

      const universal = new Set(
        (await tx.select({ key: universalEntitlements.key }).from(universalEntitlements)).map((u) => u.key),
      )

      const fields = {
        name: v.name,
        description: v.description,
        monthlyPrice: v.monthlyPrice,
        annualPrice: v.annualPrice,
        currency: v.currency,
        trialDays: v.trialDays,
        tier: v.tier,
        sortOrder: v.sortOrder,
        isPopular: v.isPopular,
        highlights: v.highlights,
        highlightsHeading: v.highlightsHeading,
        ctaLabel: v.ctaLabel,
        ctaUrl: v.ctaUrl,
        active: v.active,
      }

      let planId: string
      if (v.id) {
        const updated = await tx.update(plans).set(fields).where(eq(plans.id, v.id)).returning({ id: plans.id })
        if (updated.length === 0) throw new CatalogueError('That plan no longer exists.')
        planId = v.id
      } else {
        const [row] = await tx
          .insert(plans)
          .values({ ...fields, code: v.code ?? (await uniqueCode(tx, v.name)) })
          .returning({ id: plans.id })
        planId = row.id
      }

      // Features: a universal key is already everyone's, so it is neither
      // written nor shown on a plan. Existing rows for it are left alone, so
      // taking it off the universal list later falls back to what the plan had.
      const wanted = new Set(v.features.filter((k) => !universal.has(k)))
      const managedFeatures = FEATURE_KEYS.filter((k) => !universal.has(k))
      const off = managedFeatures.filter((k) => !wanted.has(k))
      if (off.length > 0) {
        await tx
          .delete(planEntitlements)
          .where(and(eq(planEntitlements.planId, planId), inArray(planEntitlements.key, off)))
      }
      for (const key of wanted) {
        await tx
          .insert(planEntitlements)
          .values({ planId, key, value: true })
          .onConflictDoUpdate({
            target: [planEntitlements.planId, planEntitlements.key],
            set: { value: true, updatedAt: new Date() },
          })
      }

      // Limits.
      const unsetLimits = LIMIT_KEYS.filter((k) => !(k in v.limits))
      if (unsetLimits.length > 0) {
        await tx
          .delete(planEntitlements)
          .where(and(eq(planEntitlements.planId, planId), inArray(planEntitlements.key, unsetLimits)))
      }
      for (const [key, value] of Object.entries(v.limits)) {
        await tx
          .insert(planEntitlements)
          .values({ planId, key, value: jsonValue(value) })
          .onConflictDoUpdate({
            target: [planEntitlements.planId, planEntitlements.key],
            set: { value: jsonValue(value), updatedAt: new Date() },
          })
      }

      // Off-ladder plans are not in the ladder read; hand its rows in explicitly.
      const own = await tx
        .select({ key: planEntitlements.key, value: planEntitlements.value })
        .from(planEntitlements)
        .where(eq(planEntitlements.planId, planId))
      await assertDependenciesHold(tx, {
        id: planId,
        tier: v.tier,
        entitlements: Object.fromEntries(own.map((r) => [r.key, r.value as EntitlementValue])),
      })

      return planId
    })

    revalidateCatalogue()
    return { id }
  } catch (e) {
    return fail(e)
  }
}

/** Replace the universal list (registry keys only; any other row is left alone). */
export async function setUniversalFeatures(keys: string[]): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const wanted = [...new Set(z.array(z.string()).max(200).parse(keys))]
    if (wanted.some((k) => !FEATURE_KEYS.includes(k))) {
      throw new CatalogueError('One of the selected features no longer exists. Reload the page.')
    }

    await ownerDb.transaction(async (tx) => {
      await lockCatalogue(tx)
      await tx.delete(universalEntitlements).where(
        wanted.length > 0
          ? and(inArray(universalEntitlements.key, [...FEATURE_KEYS]), notInArray(universalEntitlements.key, wanted))
          : inArray(universalEntitlements.key, [...FEATURE_KEYS]),
      )
      if (wanted.length > 0) {
        await tx
          .insert(universalEntitlements)
          .values(wanted.map((key) => ({ key })))
          .onConflictDoNothing()
      }
      await assertDependenciesHold(tx)
    })

    revalidateCatalogue()
    return {}
  } catch (e) {
    return fail(e)
  }
}

/**
 * Set the tier order. `orderedPlanIds` is the COMPLETE list of on-ladder plans,
 * lowest tier first; a stale list (someone added or removed a plan meanwhile)
 * is refused rather than guessed at.
 */
export async function reorderPlanTiers(orderedPlanIds: string[]): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const ids = z.array(z.string().uuid()).max(99).parse(orderedPlanIds)
    if (new Set(ids).size !== ids.length) throw new CatalogueError('A plan appears twice in the order.')

    await ownerDb.transaction(async (tx) => {
      await lockCatalogue(tx)
      const current = await tx.select({ id: plans.id, tier: plans.tier }).from(plans)
      const onLadder = current.filter((p) => p.tier !== null).map((p) => p.id)
      if (onLadder.length !== ids.length || !onLadder.every((id) => ids.includes(id))) {
        throw new CatalogueError('The plans changed while you were editing. Reload the page and try again.')
      }
      for (const [i, id] of ids.entries()) {
        await tx.update(plans).set({ tier: i + 1 }).where(eq(plans.id, id))
      }
      await assertDependenciesHold(tx)
    })

    revalidateCatalogue()
    return {}
  } catch (e) {
    return fail(e)
  }
}
