import 'server-only'
import { asc, eq, sql } from 'drizzle-orm'
import { ownerDb, withPublicApp } from '@/db'
import { planDisplayGroups, planDisplayItemTexts, planDisplayItems, plans } from '@/db/schema'
import { requirePlatformAdmin } from '../guard'
import { defaultLayout, getDisplayFeature, placeUnassigned, publicGroups, type ComparisonLayout, type PublicGroup } from './comparison-layout'

/**
 * Readers for the pricing comparison's layout (migration 0206).
 *
 * Same split as plans/public.ts vs plans/data.ts: the public one runs on the
 * restricted app connection (RLS reduces it to ACTIVE rows) and returns only
 * words and keys; the admin one runs on the owner connection behind
 * requirePlatformAdmin() and returns everything, hidden rows included. Neither
 * touches an entitlement: what a plan includes is read from the plan itself.
 */

/** Rows as stored, in display order. */
type Stored = {
  groups: { id: string; title: string; active: boolean }[]
  items: { id: string; groupId: string; featureKey: string; label: string | null; active: boolean }[]
  /** Custom cell text: item id -> plan id -> words. */
  texts?: Map<string, Record<string, string>>
}

function groupTexts(rows: { itemId: string; planId: string; text: string }[]): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>()
  for (const r of rows) map.set(r.itemId, { ...(map.get(r.itemId) ?? {}), [r.planId]: r.text })
  return map
}

function assemble({ groups, items, texts }: Stored): ComparisonLayout {
  return groups.map((g) => ({
    id: g.id,
    title: g.title,
    active: g.active,
    items: items
      .filter((i) => i.groupId === g.id)
      .map((i) => ({ id: i.id, featureKey: i.featureKey, label: i.label, active: i.active, texts: texts?.get(i.id) ?? {} })),
  }))
}

/**
 * The categories and rows the landing page shows. With nothing configured it is
 * the catalogue's own layout, so the page is complete before anyone edits it.
 */
export type PublicComparison = { groups: PublicGroup[] }

export async function getPublicComparison(): Promise<PublicComparison> {
  try {
    return { groups: await readPublicComparison() }
  } catch (e) {
    // The layout is presentation. If it cannot be read (say the tables are not
    // there yet during a deploy), the pricing table still renders, on the layout
    // derived from the catalogue, instead of the whole section failing with it.
    console.error('[plan-comparison] using the default layout:', e instanceof Error ? e.name : 'unknown')
    return { groups: publicGroups(defaultLayout()) }
  }
}

/** Custom cell text. Its own read: if the table is not there yet, the layout still shows, with ticks. */
async function readTexts(): Promise<Map<string, Record<string, string>>> {
  const rows = await withPublicApp((tx) =>
    tx.select({ itemId: planDisplayItemTexts.itemId, planId: planDisplayItemTexts.planId, text: planDisplayItemTexts.text }).from(planDisplayItemTexts),
  )
  return groupTexts(rows)
}

async function readPublicComparison(): Promise<PublicGroup[]> {
  const texts = await readTexts().catch(() => new Map<string, Record<string, string>>())
  const stored = await withPublicApp(async (tx) => ({
    groups: await tx
      .select({ id: planDisplayGroups.id, title: planDisplayGroups.title, active: planDisplayGroups.active })
      .from(planDisplayGroups)
      .orderBy(asc(planDisplayGroups.sortOrder), asc(planDisplayGroups.title)),
    items: await tx
      .select({
        id: planDisplayItems.id,
        groupId: planDisplayItems.groupId,
        featureKey: planDisplayItems.featureKey,
        label: planDisplayItems.label,
        active: planDisplayItems.active,
      })
      .from(planDisplayItems)
      .orderBy(asc(planDisplayItems.sortOrder)),
  }))
  // Nothing visible at all means nothing configured (a saved layout always has at
  // least one visible row — see layoutProblem), so fall back to the derived one.
  if (stored.groups.length === 0) return publicGroups(defaultLayout())
  return publicGroups(assemble({ ...stored, texts }))
}

export type AdminComparison = {
  /** What the editor starts from: the stored layout plus any new feature placed in its category. */
  layout: ComparisonLayout
  /** Exactly what is stored (the default layout while nothing is saved). */
  stored: ComparisonLayout
  /** Keys of features placed by the editor that are not saved yet. */
  added: string[]
  /** The active plans, in the order the pricing table shows them — the columns custom cell text is set for. */
  plans: { id: string; name: string }[]
  /** False while the layout is the derived default, not yet saved. */
  configured: boolean
  /** Changes whenever anything is saved; the editor sends it back so a stale edit cannot overwrite a newer one. */
  revision: string
}

/** The current revision of what is stored (count and latest change across both tables). */
export async function currentRevision(db: typeof ownerDb = ownerDb): Promise<string> {
  const [g] = await db
    .select({ n: sql<number>`count(*)::int`, at: sql<string | null>`max(${planDisplayGroups.updatedAt})::text` })
    .from(planDisplayGroups)
  const [i] = await db
    .select({ n: sql<number>`count(*)::int`, at: sql<string | null>`max(${planDisplayItems.updatedAt})::text` })
    .from(planDisplayItems)
  const [t] = await db.select({ n: sql<number>`count(*)::int` }).from(planDisplayItemTexts)
  return `${g.n}:${g.at ?? ''}|${i.n}:${i.at ?? ''}|${t.n}`
}

export async function getAdminComparison(): Promise<AdminComparison> {
  await requirePlatformAdmin()
  const groups = await ownerDb
    .select({ id: planDisplayGroups.id, title: planDisplayGroups.title, active: planDisplayGroups.active })
    .from(planDisplayGroups)
    .orderBy(asc(planDisplayGroups.sortOrder), asc(planDisplayGroups.title))
  const items = await ownerDb
    .select({
      id: planDisplayItems.id,
      groupId: planDisplayItems.groupId,
      featureKey: planDisplayItems.featureKey,
      label: planDisplayItems.label,
      active: planDisplayItems.active,
    })
    .from(planDisplayItems)
    .orderBy(asc(planDisplayItems.sortOrder))
  const revision = await currentRevision()
  const texts = groupTexts(await ownerDb.select({ itemId: planDisplayItemTexts.itemId, planId: planDisplayItemTexts.planId, text: planDisplayItemTexts.text }).from(planDisplayItemTexts))
  // The columns of the pricing table: the plans on sale, in its order.
  const planRows = await ownerDb
    .select({ id: plans.id, name: plans.name })
    .from(plans)
    .where(eq(plans.active, true))
    .orderBy(asc(plans.sortOrder), asc(plans.monthlyPrice), asc(plans.name))
  if (groups.length === 0) {
    const layout = defaultLayout()
    return { layout, stored: layout, added: [], plans: planRows, configured: false, revision }
  }
  const stored = assemble({ groups, items, texts })
  // Rows that can no longer be shown (a retired key, or one of the dashboard's individual widgets, which the
  // single dashboard row now summarises) are dropped from the editor's copy; `stored` keeps them, so the editor
  // reads as unsaved and saving writes the cleaned layout.
  const cleaned = stored.map((g) => ({ ...g, items: g.items.filter((i) => getDisplayFeature(i.featureKey)) }))
  const { layout, added } = placeUnassigned(cleaned)
  return { layout, stored, added, plans: planRows, configured: true, revision }
}
