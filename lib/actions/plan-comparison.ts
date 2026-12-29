'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { ownerDb } from '@/db'
import { planDisplayGroups, planDisplayItemTexts, planDisplayItems } from '@/db/schema'
import { PlatformError, requirePlatformAdmin } from '@/lib/platform/guard'
import { currentRevision } from '@/lib/platform/plans/comparison'
import { layoutProblem, type ComparisonLayout } from '@/lib/platform/plans/comparison-layout'
import { pgError, zodErrorMessage } from '@/lib/utils/errors'

/**
 * Platform-admin write for the pricing comparison's layout. Same shape as
 * lib/actions/plan-addons.ts: requirePlatformAdmin() first, then the owner
 * connection, the only role with write grants on these tables.
 *
 * DISPLAY ONLY. This writes headings, the order of rows, their visibility and
 * their display words. It never reads or writes a plan, a subscription, an
 * entitlement or a price, and the keys it accepts are checked against the
 * catalogue but never altered. Whether a plan gets a tick stays decided by the
 * plan's own resolved entitlements.
 *
 * One action replaces the whole layout, atomically: the editor works on a local
 * copy (drag, rename, hide) and saves it once, so a half-applied reorder can never
 * be seen by the public page. `expectedRevision` refuses a save made from a copy
 * that someone else has since changed.
 */

type Result = { error?: string }

function fail(e: unknown): Result {
  if (e instanceof PlatformError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const { code } = pgError(e)
  if (code === '23505') return { error: 'A feature is listed twice. Remove the duplicate and save again.' }
  if (code === '23514') return { error: 'One of the names, labels or cell texts is outside what is allowed.' }
  if (code === '23503') return { error: 'A plan used for custom text no longer exists. Reload the page and try again.' }
  console.error('[plan-comparison] save failed:', e)
  return { error: 'Something went wrong. Please try again.' }
}

const layoutInput = z.array(
  z.object({
    title: z.string(),
    active: z.boolean(),
    items: z.array(
      z.object({
        featureKey: z.string().max(100),
        label: z.string().nullable(),
        active: z.boolean(),
        /** plan id -> words shown instead of the tick for that plan. */
        texts: z.record(z.string().uuid(), z.string()).default({}),
      }),
    ),
  }),
)

/**
 * Replace the layout. An empty list clears it, which puts the page back on the
 * layout derived from the catalogue.
 */
export async function saveComparisonLayout(
  input: { title: string; active: boolean; items: { featureKey: string; label: string | null; active: boolean; texts?: Record<string, string> }[] }[],
  expectedRevision: string,
): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const parsed = layoutInput.parse(input)
    const layout: ComparisonLayout = parsed.map((g, gi) => ({
      id: String(gi),
      title: g.title,
      active: g.active,
      items: g.items.map((i, ii) => ({ id: `${gi}.${ii}`, featureKey: i.featureKey, label: i.label, active: i.active, texts: i.texts })),
    }))
    const problem = layoutProblem(layout)
    if (problem) throw new PlatformError(problem)

    await ownerDb.transaction(async (tx) => {
      if ((await currentRevision(tx as unknown as typeof ownerDb)) !== expectedRevision) {
        throw new PlatformError('The comparison was changed by someone else while you were editing. Reload the page and try again.')
      }
      await tx.delete(planDisplayItems)
      await tx.delete(planDisplayGroups)
      for (const [gi, g] of layout.entries()) {
        const [row] = await tx
          .insert(planDisplayGroups)
          .values({ title: g.title.trim(), active: g.active, sortOrder: gi + 1 })
          .returning({ id: planDisplayGroups.id })
        if (g.items.length > 0) {
          const inserted = await tx
            .insert(planDisplayItems)
            .values(
              g.items.map((i, ii) => ({
                groupId: row.id,
                featureKey: i.featureKey,
                label: i.label?.trim() ? i.label.trim() : null,
                active: i.active,
                sortOrder: ii + 1,
              })),
            )
            .returning({ id: planDisplayItems.id, sortOrder: planDisplayItems.sortOrder })
          // Custom cell text, for the plans that are still there (a retired id would fail the foreign key).
          const texts = inserted.flatMap((ins) =>
            Object.entries(g.items[ins.sortOrder - 1].texts ?? {}).flatMap(([planId, text]) => (text.trim() ? [{ itemId: ins.id, planId, text: text.trim() }] : [])),
          )
          if (texts.length > 0) await tx.insert(planDisplayItemTexts).values(texts)
        }
      }
    })

    revalidatePath('/admin/plans/comparison')
    revalidatePath('/') // the public pricing section
    return {}
  } catch (e) {
    return fail(e)
  }
}
