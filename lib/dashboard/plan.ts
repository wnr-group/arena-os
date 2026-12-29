import 'server-only'
import type { ActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { getEntitlements } from '@/lib/platform/entitlements'
import { moduleGranted } from '@/lib/platform/entitlement-guard'
import { planOverview, type OverviewPlan } from './widgets'

/**
 * What this member's Overview shows. The one place the dashboard meets the
 * entitlement system: it resolves the plan once (the same per-request-cached
 * read every other check uses, and the same fail-closed `moduleGranted` rule) and
 * hands the answers to the pure planner. Presentation only — the widgets draw on
 * report readers that enforce their own access, and RLS is the guard underneath.
 */
export async function getOverviewPlan(ctx: ActiveContext): Promise<OverviewPlan> {
  const e = await getEntitlements(ctx)
  const resolved = { entitlements: e.entitlements, hasPlan: e.plan !== null }
  return planOverview({ has: (key) => moduleGranted(resolved, key), manager: isManager(ctx.role) })
}
