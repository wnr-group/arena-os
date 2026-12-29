import 'server-only'
import { count, desc, eq, sql } from 'drizzle-orm'
import { ownerDb } from '@/db'
import { messagingCreditLedger, messagingSettings, tenants } from '@/db/schema'
import { requirePlatformAdmin } from '@/lib/platform/guard'

/**
 * Platform-admin reads of messaging. Cross-tenant by design, so they run on the
 * owner connection (RLS bypassed) and each ENFORCES requirePlatformAdmin()
 * itself — same rule as lib/platform/data.ts. A page-level guard is not the
 * boundary.
 */

export async function listMessagingOverview() {
  await requirePlatformAdmin()
  return ownerDb
    .select({
      tenantId: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      platformEnabled: messagingSettings.platformEnabled,
      ownerEnabled: messagingSettings.ownerEnabled,
      balance: messagingSettings.creditBalance,
      threshold: messagingSettings.lowBalanceThreshold,
    })
    .from(tenants)
    .innerJoin(messagingSettings, eq(messagingSettings.tenantId, tenants.id))
    .orderBy(tenants.name)
}

export type UsageRange = { from: string; to: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Last 30 days, in the tenant's own timezone, unless a valid range is given. */
export function resolveUsageRange(from?: string, to?: string): UsageRange {
  const today = new Date()
  const end = to && DAY.test(to) ? to : today.toISOString().slice(0, 10)
  const start =
    from && DAY.test(from)
      ? from
      : new Date(new Date(`${end}T00:00:00Z`).getTime() - 29 * 86_400_000).toISOString().slice(0, 10)
  return start <= end ? { from: start, to: end } : { from: end, to: start }
}

export const LEDGER_PAGE_SIZE = 10

export async function getTenantMessaging(
  tenantId: string,
  range: UsageRange,
  ledgerPaging: { page: number; pageSize: number } = { page: 1, pageSize: LEDGER_PAGE_SIZE },
) {
  await requirePlatformAdmin()

  const [tenant] = await ownerDb
    .select({ timezone: tenants.timezone })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
  if (!tenant) return null

  const [settings] = await ownerDb
    .select()
    .from(messagingSettings)
    .where(eq(messagingSettings.tenantId, tenantId))
    .limit(1)
  if (!settings) return null

  const [{ n: ledgerTotal }] = await ownerDb
    .select({ n: count() })
    .from(messagingCreditLedger)
    .where(eq(messagingCreditLedger.tenantId, tenantId))
  const ledgerPage = Math.min(ledgerPaging.page, Math.max(1, Math.ceil(ledgerTotal / ledgerPaging.pageSize)))
  const ledger = await ownerDb
    .select()
    .from(messagingCreditLedger)
    .where(eq(messagingCreditLedger.tenantId, tenantId))
    .orderBy(desc(messagingCreditLedger.createdAt), desc(messagingCreditLedger.id))
    .limit(ledgerPaging.pageSize)
    .offset((ledgerPage - 1) * ledgerPaging.pageSize)

  // Calendar days in the business's own timezone, both ends inclusive.
  const usage = await ownerDb.execute<{ status: string; n: number; credits: number }>(sql`
    select status, count(*)::int as n, coalesce(sum(credits_charged), 0)::int as credits
      from public.message_log
     where tenant_id = ${tenantId}::uuid
       and (created_at at time zone ${tenant.timezone})::date between ${range.from}::date and ${range.to}::date
     group by status`)

  const by = (...s: string[]) => usage.rows.filter((r) => s.includes(r.status)).reduce((a, r) => a + r.n, 0)
  return {
    settings,
    ledger,
    ledgerTotal,
    ledgerPage,
    usage: {
      sent: by('sent', 'delivered'),
      failed: by('failed'),
      skipped: by('skipped'),
      credits: usage.rows.reduce((a, r) => a + r.credits, 0),
    },
  }
}
