/**
 * The pricing comparison's layout, as pure functions.
 *
 * What is displayed is one thing, what a plan GRANTS is another, and this file
 * only ever deals with the first. A layout names entitlement keys; it cannot
 * create one, rename one or change what any plan includes. Whether a plan shows a
 * tick for a row is `entitlements[key] === true` on that plan's real, resolved
 * entitlements — the same set the application authorises against — and nothing in
 * a layout can alter it.
 *
 * No `server-only`, no React: the admin editor, the public table, the server
 * action's validation and the tests all use the same rules.
 */
import { FEATURES, FEATURE_MODULES, LIMITS, RETIRED_FEATURE_KEYS, featureLabel, getFeature, getLimit, isLimitKey, type FeatureDef } from '@/lib/platform/features/registry'
import { OVERVIEW_PRESETS, dashboardLevelId } from '@/lib/dashboard/widgets'
import { customerLevelFor } from '@/lib/customers/features'

export type LayoutItem = {
  id: string
  /** The registry feature key shown. Never edited, only chosen. */
  featureKey: string
  /** Display text only; null = the feature's own name. */
  label: string | null
  active: boolean
  /**
   * Words to show INSTEAD OF THE TICK for a plan, by plan id ("Daily summary"). Used only
   * for a plan that really includes the feature; ignored for one that does not.
   */
  texts?: Record<string, string>
}

export type LayoutGroup = {
  id: string
  title: string
  active: boolean
  items: LayoutItem[]
}

/** Order is array order. */
export type ComparisonLayout = LayoutGroup[]

export const LIMITS_OF_LAYOUT = { maxGroups: 40, maxItems: 400, titleMax: 60, labelMax: 80, textMax: 40 } as const

/**
 * The dashboard is shown as ONE row — "Dashboard overview: Basic / Business /
 * Advanced / Executive" — not as its twelve widgets. This key names that row. It is
 * a DISPLAY row, not an entitlement: no plan grants it and nothing authorises from
 * it; its text is worked out from the plan's real widget features
 * (dashboardLevel). The `dashboard.` prefix only keeps it with its module.
 */
export const DASHBOARD_LEVEL_KEY = 'dashboard.overview_level'

const DASHBOARD_LEVEL_FEATURE: FeatureDef = {
  key: DASHBOARD_LEVEL_KEY,
  label: 'Dashboard overview',
  description: 'Which dashboard version the plan includes: Basic, Business, Advanced or Executive.',
  module: 'dashboard',
}

/**
 * Customer Management is likewise ONE row ("Customer management: Basic list / Full
 * CRM / Full CRM + Loyalty") instead of its three features. Display only, like the
 * dashboard row: no plan grants this key.
 */
export const CUSTOMER_LEVEL_KEY = 'customers.management_level'

const CUSTOMER_LEVEL_FEATURE: FeatureDef = {
  key: CUSTOMER_LEVEL_KEY,
  label: 'Customer management',
  description: 'What the plan offers for customers: a basic list, a full CRM, or a full CRM with loyalty.',
  module: 'dashboard',
}

/** Rows that stand for several features, so those features are never listed one by one. */
const SUMMARY_KEYS: ReadonlySet<string> = new Set([DASHBOARD_LEVEL_KEY, CUSTOMER_LEVEL_KEY])
export const isSummaryKey = (key: string): boolean => SUMMARY_KEYS.has(key)

/** The dashboard's widgets and the customer features are summarised by their rows above. */
const isSummarised = (f: FeatureDef) => f.group === 'overview' || f.group === 'customers'

/**
 * A usage limit (branches, staff, resources) is shown as a row too: a value per plan
 * ("3", "Unlimited") rather than a tick. Display only, like every row: the number is
 * read from the plan's own limit and nothing here sets it.
 */
export const LIMITS_GROUP_TITLE = 'Usage limits'
const limitFeatures = (): FeatureDef[] => LIMITS.map((l) => ({ key: l.key, label: l.label, description: l.description, module: 'configuration' }))
export { isLimitKey }

/** What a row may point at: a catalogue feature (not retired, not an individual dashboard widget), a usage limit, or a summary row. */
export const getDisplayFeature = (key: string): FeatureDef | undefined => {
  if (key === DASHBOARD_LEVEL_KEY) return DASHBOARD_LEVEL_FEATURE
  if (key === CUSTOMER_LEVEL_KEY) return CUSTOMER_LEVEL_FEATURE
  const lim = getLimit(key)
  if (lim) return { key: lim.key, label: lim.label, description: lim.description, module: 'configuration' }
  const f = getFeature(key)
  return f && !RETIRED_FEATURE_KEYS.has(key) && !isSummarised(f) ? f : undefined
}

/** The feature's own name, for any row key. */
export const displayName = (key: string): string =>
  key === DASHBOARD_LEVEL_KEY ? DASHBOARD_LEVEL_FEATURE.label : key === CUSTOMER_LEVEL_KEY ? CUSTOMER_LEVEL_FEATURE.label : featureLabel(key)

/** Features that can be put on the page: the catalogue except retired keys and the dashboard's individual widgets, plus the dashboard level row. */
export const displayableFeatures = (): FeatureDef[] => [
  ...FEATURES.filter((f) => !RETIRED_FEATURE_KEYS.has(f.key) && !isSummarised(f)),
  DASHBOARD_LEVEL_FEATURE,
  CUSTOMER_LEVEL_FEATURE,
  ...limitFeatures(),
]

/**
 * The layout used until an administrator saves one: the catalogue's own modules as
 * headings, every feature under its module, in catalogue order. Derived, never
 * stored, so a new feature appears here by itself.
 */
export function defaultLayout(): ComparisonLayout {
  const modules = FEATURE_MODULES.map((m) => ({
    id: `default:${m.id}`,
    title: m.label,
    active: true,
    items: displayableFeatures()
      .filter((f) => f.module === m.id && !isLimitKey(f.key))
      .map((f) => ({ id: `default:${f.key}`, featureKey: f.key, label: null, active: true })),
  })).filter((g) => g.items.length > 0)
  // The usage limits are their own category, last.
  const limits = LIMITS.map((l) => ({ id: `default:${l.key}`, featureKey: l.key, label: null, active: true }))
  return limits.length > 0 ? [...modules, { id: 'default:limits', title: LIMITS_GROUP_TITLE, active: true, items: limits }] : modules
}

/** Catalogue features that no row (active or hidden) points at, so a new feature is never forgotten. */
export function unassignedFeatures(layout: ComparisonLayout): FeatureDef[] {
  const placed = new Set(layout.flatMap((g) => g.items.map((i) => i.featureKey)))
  return displayableFeatures().filter((f) => !placed.has(f.key))
}

/**
 * Put every catalogue feature that no row points at into the category that already
 * holds the most features of its module (else the last category), visible, with no
 * custom label. Used by the editor so a newly introduced feature appears as an
 * ordinary row for the administrator to review, relabel or hide, and so none is
 * forgotten. Pure: returns a copy and the keys it placed.
 */
export function placeUnassigned(layout: ComparisonLayout): { layout: ComparisonLayout; added: string[] } {
  const missing = unassignedFeatures(layout)
  if (missing.length === 0 || layout.length === 0) return { layout, added: [] }
  const next = layout.map((g) => ({ ...g, items: [...g.items] }))
  for (const f of missing) {
    if (isLimitKey(f.key)) {
      let limitsHome = next.find((g) => g.items.some((i) => isLimitKey(i.featureKey)))
      if (!limitsHome) {
        limitsHome = { id: 'placed:limits', title: LIMITS_GROUP_TITLE, active: true, items: [] }
        next.push(limitsHome)
      }
      limitsHome.items.push({ id: `placed:${f.key}`, featureKey: f.key, label: null, active: true })
      continue
    }
    const score = (g: LayoutGroup) => g.items.filter((i) => getDisplayFeature(i.featureKey)?.module === f.module).length
    const home = next.reduce((best, g) => (score(g) > score(best) ? g : best), next[next.length - 1])
    home.items.push({ id: `placed:${f.key}`, featureKey: f.key, label: null, active: true })
  }
  return { layout: next, added: missing.map((f) => f.key) }
}

/** The words shown for a row: the admin's label, else the feature's own name. */
export const rowLabel = (item: Pick<LayoutItem, 'featureKey' | 'label'>): string => item.label?.trim() || displayName(item.featureKey)

/** Why a layout cannot be saved, or null. The server action refuses on this; the editor shows it. */
export function layoutProblem(layout: ComparisonLayout): string | null {
  const L = LIMITS_OF_LAYOUT
  if (layout.length > L.maxGroups) return `Use at most ${L.maxGroups} categories.`
  const seen = new Set<string>()
  let items = 0
  for (const g of layout) {
    const title = g.title.trim()
    if (title.length === 0) return 'Every category needs a name.'
    if (title.length > L.titleMax) return `Keep category names under ${L.titleMax + 1} characters.`
    for (const i of g.items) {
      items++
      if (!getDisplayFeature(i.featureKey)) return 'One of the features is no longer in the catalogue. Remove it and save again.'
      if (seen.has(i.featureKey)) return `“${displayName(i.featureKey)}” is listed more than once.`
      seen.add(i.featureKey)
      for (const t of Object.values(i.texts ?? {})) {
        if (t.trim().length > L.textMax) return `Keep custom cell text under ${L.textMax + 1} characters.`
      }
      if (i.label !== null && (i.label.trim().length === 0 || i.label.trim().length > L.labelMax)) {
        return `Keep display labels between 1 and ${L.labelMax} characters (or clear the label to use the feature name).`
      }
    }
  }
  if (items > L.maxItems) return `Use at most ${L.maxItems} feature rows.`
  // A saved layout must show something: with nothing visible the public page cannot tell
  // "hidden on purpose" from "never configured" and would fall back to the default.
  // (An EMPTY layout is allowed and means exactly that: use the default.)
  if (layout.length > 0 && !layout.some((g) => g.active && g.items.some((i) => i.active))) {
    return 'Show at least one category with at least one feature, or remove everything to use the default layout.'
  }
  return null
}

// ── what the public table renders ───────────────────────────────────────────

/** `tick` = included or not; `level` = the dashboard version, shown as words; `limit` = a number or "Unlimited". */
export type PublicRow = {
  key: string
  label: string
  kind: 'tick' | 'level' | 'limit'
  /** Custom words by plan id, replacing the tick for a plan that includes the feature. */
  texts?: Record<string, string>
}
export type PublicGroup = { id: string; title: string; rows: PublicRow[] }

/**
 * Active categories with their active rows, in order, using the admin's wording.
 * A row whose key is no longer in the catalogue is dropped rather than shown, and
 * a category with nothing left to show disappears.
 */
export function publicGroups(layout: ComparisonLayout): PublicGroup[] {
  return layout
    .filter((g) => g.active)
    .map((g) => ({
      id: g.id,
      title: g.title.trim(),
      rows: g.items
        .filter((i) => i.active && getDisplayFeature(i.featureKey))
        .map((i): PublicRow => {
          const level = isSummaryKey(i.featureKey)
          const limit = isLimitKey(i.featureKey)
          const texts = limit ? {} : Object.fromEntries(Object.entries(i.texts ?? {}).flatMap(([plan, t]) => (t.trim() ? [[plan, t.trim()]] : [])))
          return { key: i.featureKey, label: rowLabel(i), kind: limit ? 'limit' : level ? 'level' : 'tick', ...(Object.keys(texts).length > 0 ? { texts } : {}) }
        }),
    }))
    .filter((g) => g.rows.length > 0)
}

/** Does this plan include the feature? Only a real `true` counts, exactly as the guard reads it. */
export const planHas = (entitlements: Readonly<Record<string, unknown>>, key: string): boolean => entitlements[key] === true

/**
 * The words to show for this plan on this row INSTEAD OF A TICK, or null. Only a
 * plan that really includes the feature gets them: text stored for a plan that does
 * not is never shown, so a custom message cannot claim something the plan lacks.
 */
export function cellText(
  row: Pick<PublicRow, 'key' | 'texts'>,
  plan: { id: string; entitlements: Readonly<Record<string, unknown>> },
): string | null {
  // The dashboard row has no tick: a plan "has" it when it has a dashboard version at all.
  const has = isSummaryKey(row.key) ? summaryText(row.key, plan.entitlements) !== null : planHas(plan.entitlements, row.key)
  if (!has) return null
  return row.texts?.[plan.id]?.trim() || null
}

/** The words a summary row shows for a plan (before any custom text), or null when the plan has none of what it summarises. */
export function summaryText(key: string, entitlements: Readonly<Record<string, unknown>>): string | null {
  if (key === CUSTOMER_LEVEL_KEY) return customerLevelFor((k) => planHas(entitlements, k))
  return levelFor(entitlements)
}

/** The version id a plan has (`basic` … `executive`, `custom`, or null), from its real widget features. */
export const levelIdFor = (entitlements: Readonly<Record<string, unknown>>): string | null =>
  dashboardLevelId((k) => planHas(entitlements, k))

/** The words shown for a plan's dashboard version: its default name (an administrator can replace it, per plan, with custom text on the row). */
export function levelFor(entitlements: Readonly<Record<string, unknown>>): string | null {
  const id = levelIdFor(entitlements)
  if (id === null) return null
  if (id === 'custom') return 'Custom'
  return OVERVIEW_PRESETS.find((p) => p.id === id)?.label ?? null
}

export type TableFilter = { query: string }

/**
 * What to show for a search. A search that
 * matches a category's NAME keeps all of its rows; otherwise only matching rows.
 */
export function filterGroups(
  groups: readonly PublicGroup[],
  { query }: TableFilter,
): PublicGroup[] {
  const q = query.trim().toLowerCase()
  return groups
    .map((g) => {
      const titleHit = q !== '' && g.title.toLowerCase().includes(q)
      const rows = g.rows.filter((r) => {
        return q === '' || titleHit || r.label.toLowerCase().includes(q) || Object.values(r.texts ?? {}).some((t) => t.toLowerCase().includes(q))
      })
      return { ...g, rows }
    })
    .filter((g) => g.rows.length > 0)
}
