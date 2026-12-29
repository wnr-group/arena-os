import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { tenantSubscriptions, workspaceDemos } from '@/db/schema'
import { resolveDemoState, subscriptionCoversWorkspace, type DemoState, type SubscriptionFacts } from './clock'

/**
 * Read a workspace's demo state over an already-opened transaction.
 *
 * Takes a `tx` for the same reason readEntitlements() does: it works unchanged on a
 * tenant-scoped connection (RLS: workspace_demos_select / tenant_subscriptions_select
 * show a member only their own tenant) and on the owner connection.
 *
 * The comparison clock is the DATABASE's `now()`, selected in the same statement as
 * `expires_at` — see lib/demo/clock.ts for why not the app server's clock.
 *
 * Cost for every ordinary (non-demo) tenant: one indexed primary-key lookup that finds nothing.
 */
/** The statuses that can still be granting a plan — the same three idx_tenant_subscriptions_one_live permits. */
const LIVE_STATUSES = ['trialing', 'active', 'past_due'] as const

export async function readDemoState(tx: DB, tenantId: string): Promise<DemoState> {
  const [demo] = await tx
    .select({
      expiresAt: workspaceDemos.expiresAt,
      convertedAt: workspaceDemos.convertedAt,
      dbNow: sql<Date>`now()`.mapWith((v: string | Date) => new Date(v)),
    })
    .from(workspaceDemos)
    .where(eq(workspaceDemos.tenantId, tenantId))
    .limit(1)

  if (!demo) return { kind: 'none' }

  const [sub] = await tx
    .select({
      status: tenantSubscriptions.status,
      gatewaySubscriptionId: tenantSubscriptions.gatewaySubscriptionId,
      currentPeriodEnd: tenantSubscriptions.currentPeriodEnd,
      pastDueSince: tenantSubscriptions.pastDueSince,
    })
    .from(tenantSubscriptions)
    .where(and(eq(tenantSubscriptions.tenantId, tenantId), inArray(tenantSubscriptions.status, [...LIVE_STATUSES])))
    .orderBy(desc(tenantSubscriptions.currentPeriodStart))
    .limit(1)

  const subscription: SubscriptionFacts | null = sub ?? null
  const state = resolveDemoState({ demo, dbNow: demo.dbNow, subscription })

  // First sighting of a payment-confirmed plan on a demo workspace: remember it, so a later lapse falls back to the
  // ordinary no-plan behaviour instead of the "demo expired" wall. Idempotent and best-effort — never fails a request.
  if (!demo.convertedAt && subscriptionCoversWorkspace(subscription, demo.dbNow)) {
    void ownerDb
      .update(workspaceDemos)
      .set({ convertedAt: sql`now()` })
      .where(and(eq(workspaceDemos.tenantId, tenantId), sql`${workspaceDemos.convertedAt} is null`))
      .catch((e) => console.error('[demo] could not record conversion:', e))
  }

  return state
}
