import 'server-only'
import { sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { addDaysISO } from './rules'
import { generateRecurringCore, GENERATION_HORIZON_DAYS, type Actor } from './service'

/**
 * Keep every tenant's recurring roster materialised, without anyone opening it.
 *
 * Shifts are rows. A recurring pattern produces them only when something asks —
 * a manager loading the roster page, or saving the pattern — and only for the
 * days from today forward (generateRecurringCore never writes the past). So the
 * employee absence report, which reads those rows, used to depend on whether a
 * manager happened to look at the roster before each day went by: an unviewed
 * day had no shift and so could never be an absence.
 *
 * Running this daily closes the gap. The generator already looks
 * GENERATION_HORIZON_DAYS (56) ahead, so even a few missed runs leave every
 * upcoming day already generated; by the time a day is past it has a row.
 *
 * Idempotent (generation skips dates that already have a row, and an
 * overridden, cancelled or hand-edited one is never recreated), safe to run
 * concurrently or repeatedly, and per-tenant isolated: one tenant failing does
 * not stop the rest. It runs as the owner connection with a system actor (no
 * membership), the same way the other cron jobs do.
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
