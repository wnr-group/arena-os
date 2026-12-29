import { accessHasEnded } from '@/lib/platform/billing/dunning-policy'

/**
 * The 10-minute demo — the RULES, with no I/O.
 *
 * ── Server-authoritative ────────────────────────────────────────────────────
 * The clock lives in `workspace_demos` (migration 0199). `expires_at` is computed
 * by the DATABASE clock inside the workspace-creation transaction and a trigger
 * refuses to move it afterwards, so nothing a browser does — refresh, log out and
 * back in, a second browser — can restart it. Every verdict below compares that
 * stored instant with the DATABASE's `now()` (read in the same query), never with
 * a timestamp from the client and not even with this server's own clock, so a
 * skewed app host cannot grant or withhold time either.
 *
 * ── Demo expiry is NOT subscription status ──────────────────────────────────
 * A workspace is `locked` only when its demo has run out AND nothing has since
 * paid for it. The two facts are stored separately (workspace_demos vs
 * tenant_subscriptions) and combined only here. Locking never deletes anything.
 */

/** Length of the free exploration period, in seconds. */
export const DEMO_DURATION_SECONDS = 10 * 60

export type DemoState =
  /** Not a demo workspace, or one that has since been paid for. */
  | { kind: 'none' }
  /** Demo running. `remainingMs` was measured against the DB clock at read time. */
  | { kind: 'active'; expiresAt: Date; remainingMs: number; serverNow: Date }
  /** Demo over and unpaid: the workspace is locked behind the upgrade screen. */
  | { kind: 'locked'; expiredAt: Date }

export type DemoRow = { expiresAt: Date; convertedAt: Date | null }

/** The live subscription, as much of it as the decision needs. */
export type SubscriptionFacts = {
  status: string
  gatewaySubscriptionId: string | null
  currentPeriodEnd: Date
  pastDueSince: Date | null
}

/**
 * Has a subscription actually paid for this workspace right now?
 *
 *   active / past_due   the gateway confirmed a charge (past_due keeps its dunning grace)
 *   trialing, no gateway id   an operator-assigned plan or a signup free trial — real, granted access
 *   trialing, gateway id      checkout started but NOT yet paid (Razorpay "authenticated"):
 *                             deliberately does NOT unlock; the verified webhook promotes it to active
 *
 * …and in every case only while the period (plus any dunning grace) has not ended.
 */
export function subscriptionCoversWorkspace(sub: SubscriptionFacts | null, now: Date): boolean {
  if (!sub) return false
  if (accessHasEnded(sub, now)) return false
  if (sub.status === 'active' || sub.status === 'past_due') return true
  if (sub.status === 'trialing') return sub.gatewaySubscriptionId === null
  return false
}

export function resolveDemoState(args: {
  demo: DemoRow | null
  /** The DATABASE's now(). */
  dbNow: Date
  subscription: SubscriptionFacts | null
}): DemoState {
  const { demo, dbNow, subscription } = args
  if (!demo) return { kind: 'none' }

  const remainingMs = demo.expiresAt.getTime() - dbNow.getTime()
  const paid = subscriptionCoversWorkspace(subscription, dbNow)

  if (remainingMs > 0) {
    // A workspace that has already been paid for stops being a "demo" at all: no banner, no clock.
    return paid ? { kind: 'none' } : { kind: 'active', expiresAt: demo.expiresAt, remainingMs, serverNow: dbNow }
  }

  // The demo window is over. Paid now, or paid at any earlier point (converted), is the only way past the lock:
  // a customer whose subscription later lapses falls back to the ordinary no-plan behaviour, not to a "demo expired" wall.
  if (paid || demo.convertedAt) return { kind: 'none' }
  return { kind: 'locked', expiredAt: demo.expiresAt }
}

/** `m:ss` for the banner, clamped at zero. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
