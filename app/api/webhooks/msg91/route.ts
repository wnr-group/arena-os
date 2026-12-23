import { after, NextResponse, type NextRequest } from 'next/server'
import { ownerDb } from '@/db'
import { parseDeliveryCallback, secretMatches } from '@/lib/messaging/callback'
import { applyDeliveryUpdate, sendSmsBackupWithRetry } from '@/lib/messaging/send'

/**
 * POST /api/webhooks/msg91 — delivery-status callbacks for booking messages.
 *
 * ── Authentication ──────────────────────────────────────────────────────────
 * MSG91 does not sign callbacks, so the request carries a shared secret that
 * only the gateway account and this deployment know, in a HEADER:
 * `x-webhook-token: <MSG91_WEBHOOK_SECRET>` (or `Authorization: Bearer <secret>`).
 * Configure it as a custom header on the callback at MSG91.
 *
 * It is deliberately NOT accepted in the query string: a URL is written to
 * access logs, proxies and monitoring, so a secret there leaks to everyone who
 * can read them. A request that only has `?token=` is refused like any other
 * unauthenticated one.
 *
 * With no secret configured every request is refused — fail closed. A forged
 * callback gets 401 and touches nothing.
 *
 * ── Idempotency and timing ──────────────────────────────────────────────────
 * MSG91 retries a callback up to 4 times and gives up on one that takes over 8
 * seconds. applyDeliveryUpdate() is replay-safe (see send.ts), so any number of
 * repeats change nothing. It is quick (two small queries), and the SMS backup —
 * a network call — runs in after(), once the 200 is already on its way.
 *
 * A callback for an id we do not know answers 404: a real one can race ahead of
 * our own write of the id, and a retry then lands. Replays of known ids are 200.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<NextResponse> {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  const given = request.headers.get('x-webhook-token') ?? bearer
  if (!secretMatches(given, process.env.MSG91_WEBHOOK_SECRET)) {
    return NextResponse.json({ status: 'unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ status: 'unreadable' }, { status: 400 })
  }

  // Field NAMES only (never values): lets the rollout check see whether MSG91
  // echoes our crqid back. See docs/messaging-rollout.md.
  const first = Array.isArray(body) ? body[0] : body
  if (first && typeof first === 'object') console.info('[msg91-callback] fields:', Object.keys(first).slice(0, 30).join(','))

  const updates = parseDeliveryCallback(body)
  let unknown = 0
  try {
    for (const u of updates) {
      const r = await applyDeliveryUpdate(ownerDb, u)
      if (r.applied === 'unknown') unknown++
      if (r.applied === 'failed' && r.backup) {
        const backup = r.backup
        after(() => sendSmsBackupWithRetry(backup))
      }
    }
  } catch {
    // A real fault (database down): ask for a retry.
    return NextResponse.json({ status: 'error' }, { status: 503 })
  }

  if (updates.length > 0 && unknown === updates.length) {
    return NextResponse.json({ status: 'unknown_message' }, { status: 404 })
  }
  return NextResponse.json({ status: 'ok' }, { status: 200 })
}
