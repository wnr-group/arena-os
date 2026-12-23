import { NextResponse, type NextRequest } from 'next/server'
import { sweepStalledMessages } from '@/lib/messaging/send'
import { cronAuthFailure } from '@/lib/cron/auth'

/**
 * Scheduler hook (every 5 minutes). It parks messaging rows stuck in `queued` —
 * a process that died mid-send, or a write that threw — as "stalled" WITHOUT
 * refunding them (the outcome is unknown), and sends any lost SMS backup for a
 * confirmed WhatsApp failure. See sweepStalledMessages().
 *
 * Machine-to-machine: no session, no tenant. Authentication is the shared
 * CRON_SECRET bearer check in lib/cron/auth.ts. The response is only a count.
 *
 * Safe to call repeatedly or concurrently: each row is claimed FOR UPDATE SKIP
 * LOCKED and re-checked as still queued.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(request: NextRequest): Promise<NextResponse> {
  const denied = cronAuthFailure(request)
  if (denied) return denied
  const { settled, backupsSent } = await sweepStalledMessages()
  return NextResponse.json({ settled, backupsSent })
}

export const GET = handle
export const POST = handle
