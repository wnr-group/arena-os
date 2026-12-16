import { NextResponse, type NextRequest } from 'next/server'
import { generateRosterForAllTenants } from '@/lib/roster/cron'
import { cronAuthFailure } from '@/lib/cron/auth'

/**
 * Scheduler hook that keeps recurring rosters generated for every tenant, so the
 * shifts (and the absence report built on them) exist whether or not anyone
 * opened the roster page. See generateRosterForAllTenants().
 *
 * Machine-to-machine: no session, no tenant. Authentication is the shared
 * CRON_SECRET bearer check in lib/cron/auth.ts. The response is only counts.
 *
 * Safe to call repeatedly or concurrently: generation skips dates that already
 * have a row.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(request: NextRequest): Promise<NextResponse> {
  const denied = cronAuthFailure(request)
  if (denied) return denied
  const { tenants, created, failed } = await generateRosterForAllTenants()
  return NextResponse.json({ tenants, created, failed })
}

export const GET = handle
export const POST = handle
