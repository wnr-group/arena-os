import 'server-only'
import { hasEntitlement } from '@/lib/platform/entitlement-guard'
import { NAV_MODULE_KEYS } from '@/lib/nav/tenant-nav'
import type { ActiveContext } from '@/lib/tenant/context'

/**
 * The plan modules this workspace is granted, among the ones the nav depends
 * on — the `enabledModules` the sidebar, tab strips and dashboard shortcuts
 * filter with. Derived from NAV_ITEMS, so gating a new nav entry with `module`
 * is enough; there is no second list to keep in sync. Presentation only: every
 * page and action still enforces the entitlement itself.
 */
export async function getEnabledNavModules(ctx: ActiveContext): Promise<string[]> {
  const granted = await Promise.all(NAV_MODULE_KEYS.map(async (m) => ((await hasEntitlement(ctx, m)) ? m : null)))
  return granted.filter((m): m is string => m !== null)
}
