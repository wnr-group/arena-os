/**
 * The weekend days a tenant prices with, gated by its plan.
 *
 * Server-only: it reads the subscription through the entitlement guard. It lives
 * apart from lib/settings/business-profile.ts because client components import
 * that file for its constants, and a (even lazy) import of the guard there pulls
 * the database driver into the browser bundle and breaks the production build.
 */
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type * as schema from '@/db/schema'
import { hasPublicEntitlement } from '@/lib/platform/entitlement-guard'
import { WEEKDAY_WEEKEND_KEY } from '@/lib/platform/features/registry'
import { loadStoredWeekendDays } from './business-profile'

type Db = NodePgDatabase<typeof schema>

/**
 * The weekday numbers (0=Sun...6=Sat) this tenant treats as weekend for
 * pricing (M22 #2) — read once per pricing call by priceBookingSlots
 * (lib/booking/service.ts) and startWalkinCore (lib/booking/walkin.ts), same
 * "read inside the billing/booking transaction" discipline as
 * loadInvoicePrefix.
 *
 * Plan feature `pricing.weekday_weekend`. This is the ONE place every pricing
 * path (public availability, booking, walk-ins, reschedule, the wizards) learns
 * which days are weekend, so a plan without the feature prices every day at the
 * weekday rate — exactly as before weekend pricing existed — and an empty list
 * is already how "no weekend days" is expressed. Stored rates and days are left
 * untouched, so they apply again as soon as the plan includes the feature.
 * Read on the owner connection: a public booking page has no staff session
 * that RLS would let see the subscription. `tenantId` is always the resolved
 * tenant of the request, never client input.
 */
export async function loadWeekendDays(tx: Db, tenantId: string): Promise<number[]> {
  if (!(await hasPublicEntitlement(tenantId, WEEKDAY_WEEKEND_KEY))) return []
  return loadStoredWeekendDays(tx, tenantId)
}
