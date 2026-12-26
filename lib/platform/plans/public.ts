import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { withPublicApp } from '@/db'
import { planEntitlements, plans } from '@/db/schema'
import { loadCatalogueSnapshot } from '@/lib/platform/features/catalogue'
import { resolveEffective } from '@/lib/platform/features/resolve'

/**
 * The plan catalogue as an ANONYMOUS visitor may see it (M16 #6).
 *
 * ── Why this is not listPlans() ─────────────────────────────────────────────
 *
 * lib/platform/plans/data.ts runs on the OWNER connection behind
 * requirePlatformAdmin(), and returns things a stranger has no business seeing:
 * the Razorpay `plan_…` references, and how many tenants are on each plan. The
 * signup page needs neither, and calling that reader from a public route would
 * mean either weakening its guard or leaking operator data into an RSC payload.
 *
 * So this is a separate, deliberately narrow reader on the RESTRICTED app
 * connection with no identity set at all. Two things then protect it:
 *
 *   * `plans_select_active` (0079) — `for select using (active)`, with no
 *     tenant predicate. A retired plan is invisible here even to a query that
 *     asked for it by id, so an inactive plan cannot be subscribed to by
 *     guessing its id from an older page load.
 *   * the column list below, which simply never mentions the gateway columns.
 *
 * `plan_entitlements_select` is expressed as "visible exactly when its plan is",
 * so the entitlement rows follow the same rule with nothing extra to maintain.
 *
 * Prices come from these rows and are for DISPLAY. Nothing the browser sends
 * back is trusted: the signup action re-reads the plan by id server-side, and
 * lib/platform/billing/subscribe.ts additionally proves the gateway plan
 * charges what this catalogue advertises before creating anything.
 */

/** A JSON scalar, same shape lib/platform/entitlements.ts returns. */
export type PublicEntitlementValue = number | boolean | string | null

export type PublicPlan = {
  id: string
  name: string
  /** numeric(10,2) as a string, all the way from Postgres. Never a float. */
  monthlyPrice: string
  annualPrice: string
  currency: string
  /** Whatever keys the operator has configured. Never an allow-list. */
  entitlements: Record<string, PublicEntitlementValue>
  description: string | null
  trialDays: number
  isPopular: boolean
  highlights: string[]
  highlightsHeading: string | null
  ctaLabel: string | null
  ctaUrl: string | null
  /** Name of the next tier down, for "Everything in X, plus". Null for the entry tier or a standalone plan. */
  inheritsFrom: string | null
}

export async function listPublicPlans(): Promise<PublicPlan[]> {
  return withPublicApp(async (tx) => {
    const rows = await tx
      .select({
        id: plans.id,
        name: plans.name,
        monthlyPrice: plans.monthlyPrice,
        annualPrice: plans.annualPrice,
        currency: plans.currency,
        tier: plans.tier,
        description: plans.description,
        trialDays: plans.trialDays,
        isPopular: plans.isPopular,
        highlights: plans.highlights,
        highlightsHeading: plans.highlightsHeading,
        ctaLabel: plans.ctaLabel,
        ctaUrl: plans.ctaUrl,
      })
      .from(plans)
      // The predicate is belt-and-braces — `plans_select_active` has already
      // reduced the table to active rows — so the query is correct on its own
      // terms rather than by reference to a policy in another file.
      .where(eq(plans.active, true))
      .orderBy(asc(plans.sortOrder), asc(plans.monthlyPrice), asc(plans.name))

    if (rows.length === 0) return []

    const ents = await tx
      .select({
        planId: planEntitlements.planId,
        key: planEntitlements.key,
        value: planEntitlements.value,
      })
      .from(planEntitlements)
      .orderBy(asc(planEntitlements.key))

    // What a plan EFFECTIVELY includes (universal + lower tiers + its own), so
    // the pricing card for a higher tier lists what it inherits. The lower tiers
    // may be retired plans this anonymous connection cannot see, so the ladder
    // comes from the shared catalogue snapshot; only the plan's own rows are
    // read here.
    const snapshot = await loadCatalogueSnapshot()
    const below = (tier: number | null): string | null => {
      if (tier === null) return null
      const lower = rows.filter((r) => r.tier !== null && r.tier < tier).sort((a, b) => b.tier! - a.tier!)
      return lower[0]?.name ?? null
    }
    return rows.map(({ tier, ...p }) => ({
      ...p,
      inheritsFrom: below(tier),
      entitlements: resolveEffective({
        current: {
          id: p.id,
          tier,
          entitlements: Object.fromEntries(
            ents.filter((e) => e.planId === p.id).map((e) => [e.key, e.value as PublicEntitlementValue]),
          ),
        },
        ladder: snapshot.ladder,
        universal: snapshot.universal,
      }).entitlements,
    }))
  })
}

/**
 * One active plan, by id, for the SERVER to price a signup against.
 *
 * Separate from the list because the signup action must not price a checkout
 * from whatever the browser posted back. It re-reads the row, and gets null for
 * a plan that is retired or does not exist — which the caller turns into the
 * same refusal, so a retired plan id is not distinguishable from a fabricated
 * one.
 */
export async function getPublicPlan(planId: string): Promise<PublicPlan | null> {
  const all = await listPublicPlans()
  return all.find((p) => p.id === planId) ?? null
}
