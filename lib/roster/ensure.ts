import 'server-only'
import { sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { addDaysISO } from './rules'
import { generateRecurringCore, GENERATION_HORIZON_DAYS, type Actor } from './service'

/**
 * Keep a tenant's recurring roster materialised without anyone opening it.
 *
 * Shifts are rows. A recurring pattern produces them only when something asks,
 * and only for the days from today forward (generateRecurringCore never writes
 * the past). The employee absence report reads those rows, so a day nobody
 * generated could never count as an absence.
 *
 * There is no scheduler for this (Vercel Hobby allows two daily crons, all
 * spoken for). Instead the paths that run every day anyway call
 * ensureTenantRoster(): staff clocking in and the absence report. The generator
 * looks GENERATION_HORIZON_DAYS (56) ahead, so as long as the business is used at
 * least once in that window every upcoming day already has its row by the time it
 * passes.
 *
 * Idempotent (generation skips dates that already have a row, and an
 * overridden, cancelled or hand-edited one is never recreated), safe to run
 * concurrently or repeatedly, and per-tenant isolated. It runs as the owner
 * connection with a system actor (no membership) so it works for any caller,
 * including staff whose own role could not write shifts.
 */
export async function generateRosterForAllTenants(
  db: DB = ownerDb,
  opts: { tenantIds?: string[] } = {},
): Promise<{ tenants: number; created: number; failed: number }> {
  const withPatterns = await db.execute<{ tenant_id: string }>(sql`
    select distinct tenant_id from public.recurring_schedules where status = 'active'`)
  const wanted = opts.tenantIds ? new Set(opts.tenantIds) : null
  const tenantIds = withPatterns.rows.map((r) => r.tenant_id).filter((id) => !wanted || wanted.has(id))

  // Dates are compared per branch time zone inside the generator, which clamps
  // the start to each branch's own "today"; this window only has to cover them
  // all (one day either side of UTC today).
  const today = (await db.execute<{ d: string }>(sql`select (now() at time zone 'utc')::date::text as d`)).rows[0].d
  const from = addDaysISO(today, -1)
  const to = addDaysISO(today, GENERATION_HORIZON_DAYS + 1)

  let created = 0
  let failed = 0
  for (const tenantId of tenantIds) {
    try {
      const actor: Actor = { tenantId, membershipId: null }
      const summary = await db.transaction((tx) => generateRecurringCore(tx as unknown as DB, actor, { from, to }))
      created += summary.created
    } catch (e) {
      failed++
      console.error('[roster] daily generation failed for a tenant:', e instanceof Error ? e.name : 'unknown error')
    }
  }
  return { tenants: tenantIds.length, created, failed }
}

/** Tenants already generated today on this server instance (best-effort throttle; generation is idempotent anyway). */
const generatedOn = new Map<string, string>()

/**
 * Generate this tenant's recurring roster ahead, at most once a day per server
 * instance. Never throws: it is called from user-facing actions (clock-in, a
 * report) that must not fail because roster generation did.
 */
export async function ensureTenantRoster(tenantId: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10)
  if (generatedOn.get(tenantId) === today) return
  try {
    const { failed } = await generateRosterForAllTenants(ownerDb, { tenantIds: [tenantId] })
    if (failed === 0) generatedOn.set(tenantId, today)
  } catch (e) {
    console.error('[roster] on-demand generation failed:', e instanceof Error ? e.name : 'unknown error')
  }
}
