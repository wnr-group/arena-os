/**
 * Effective entitlements, as a PURE function.
 *
 *   effective = universal ∪ (every plan at or below the tenant's tier) ∪ own plan
 *
 * No database, no clock, no `server-only`: the whole inheritance rule lives
 * here so it can be tested exhaustively and so the plan preview in the admin UI
 * computes it with the very code the guard uses. lib/platform/entitlements.ts
 * feeds it rows; nothing else decides what "inherited" means.
 *
 * ── The merge rules ─────────────────────────────────────────────────────────
 *
 * MODULES (booleans) only ever ADD. `true` anywhere in the chain grants; a
 * `false` on a higher tier does not take away what a lower tier or the
 * universal list granted. That is what makes "Growth includes everything Starter
 * has" hold without the admin re-ticking anything, and it is why the plan editor
 * has no "turn this off for this tier" control: to withhold a module from a
 * tier, it must not be on a lower tier either.
 *
 * LIMITS (numbers, `null` = unlimited, strings) are NOT unioned. The nearest
 * definition wins: the tenant's own plan, else the highest lower tier that says
 * anything. A higher tier therefore replaces a lower tier's cap (Lite 1 branch,
 * Growth 5, Business unlimited) instead of adding to it, and an explicit
 * `null` is a definition like any other.
 *
 * UNIVERSAL entries are module keys only and rank below every plan, so they can
 * be neither lowered nor outvoted by a plan's own `false`.
 *
 * No plan name or code appears anywhere in this file. Only `tier` is read, so
 * renaming a plan, or inserting a new tier between two existing ones, changes
 * nothing about how the rule works.
 */

export type EntitlementValue = number | boolean | string | null

export type LadderPlan = {
  id: string
  /** Null = off the ladder: inherits nothing, inherited by nothing. */
  tier: number | null
  entitlements: Record<string, EntitlementValue>
}

/** Where an effective entitlement came from — for the preview and upgrade UI. */
export type EntitlementSource =
  | { kind: 'universal' }
  | { kind: 'plan'; planId: string; tier: number | null; own: boolean }

export type EffectiveEntitlements = {
  entitlements: Record<string, EntitlementValue>
  /** For a `true` module: the FIRST layer that granted it. For a limit: the layer that set the value. */
  sources: Record<string, EntitlementSource>
}

export type ResolveInput = {
  /** The tenant's plan, with its own rows. */
  current: LadderPlan
  /** Every plan that could be inherited from (the loader passes all on-ladder plans, retired included). */
  ladder: readonly LadderPlan[]
  /** Universal module keys. */
  universal: readonly string[]
}

export function resolveEffective({ current, ladder, universal }: ResolveInput): EffectiveEntitlements {
  const entitlements: Record<string, EntitlementValue> = {}
  const sources: Record<string, EntitlementSource> = {}

  const apply = (values: Record<string, EntitlementValue>, source: EntitlementSource) => {
    for (const [key, value] of Object.entries(values)) {
      if (typeof value === 'boolean') {
        if (value) {
          // First grant wins for attribution: "introduced by" the lowest layer.
          if (entitlements[key] !== true) {
            entitlements[key] = true
            sources[key] = source
          }
        } else if (!Object.hasOwn(entitlements, key)) {
          // An explicit false is kept so the key is present, but never overrides.
          entitlements[key] = false
          sources[key] = source
        }
      } else {
        // Limits: later (nearer) layer replaces earlier.
        entitlements[key] = value
        sources[key] = source
      }
    }
  }

  // 1. universal — lowest rank, booleans only.
  const universalValues: Record<string, EntitlementValue> = {}
  for (const key of universal) universalValues[key] = true
  apply(universalValues, { kind: 'universal' })

  // 2. lower tiers (and equal-tier siblings), ascending, deterministic on ties.
  if (current.tier !== null) {
    const below = ladder
      .filter((p) => p.tier !== null && p.tier <= current.tier! && p.id !== current.id)
      .sort((a, b) => a.tier! - b.tier! || a.id.localeCompare(b.id))
    for (const p of below) {
      apply(p.entitlements, { kind: 'plan', planId: p.id, tier: p.tier, own: false })
    }
  }

  // 3. the tenant's own plan — highest rank.
  apply(current.entitlements, { kind: 'plan', planId: current.id, tier: current.tier, own: true })

  return { entitlements, sources }
}

/**
 * Per-feature breakdown of what a plan adds, for the preview: which module keys
 * come from the universal list, which are inherited from lower tiers, and which
 * this plan introduces itself. Derived from `resolveEffective`, never a second
 * implementation of the rule.
 */
export type PlanBreakdown = {
  universal: string[]
  /** module key -> the lower plan that first granted it */
  inherited: { key: string; fromPlanId: string }[]
  introduced: string[]
  limits: Record<string, { value: EntitlementValue; fromPlanId: string; own: boolean }>
}

export function breakdownPlan(input: ResolveInput): PlanBreakdown {
  const { entitlements, sources } = resolveEffective(input)
  const out: PlanBreakdown = { universal: [], inherited: [], introduced: [], limits: {} }
  for (const [key, value] of Object.entries(entitlements)) {
    const src = sources[key]
    if (typeof value === 'boolean') {
      if (!value) continue
      if (src.kind === 'universal') out.universal.push(key)
      else if (src.own) out.introduced.push(key)
      else out.inherited.push({ key, fromPlanId: src.planId })
    } else if (src.kind === 'plan') {
      out.limits[key] = { value, fromPlanId: src.planId, own: src.own }
    }
  }
  return out
}

/** Module keys that are effective (granted `true`). */
export function grantedModules(entitlements: Record<string, EntitlementValue>): Set<string> {
  return new Set(
    Object.entries(entitlements)
      .filter(([, v]) => v === true)
      .map(([k]) => k),
  )
}
