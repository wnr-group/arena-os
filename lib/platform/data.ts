import 'server-only'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { ownerDb } from '@/db'
import { tenants, branches, memberships, users } from '@/db/schema'
import { requirePlatformAdmin } from './guard'

/**
 * Platform-admin reads. These are CROSS-TENANT by design and run on the owner
 * connection (RLS-bypassing). Because they bypass RLS, each ENFORCES the
 * platform-admin check itself — never trust the caller (a layout that hides
 * output still executes the page, so a page-only guard would leak data into the
 * RSC payload). This is the security boundary; page guards are just for UX.
 */

export const COMPANIES_PAGE_SIZE = 25

/** One page of companies, newest first, plus the total across every page. */
export async function listCompanies(opts: { page?: number; pageSize?: number } = {}) {
  await requirePlatformAdmin()
  const pageSize = opts.pageSize ?? COMPANIES_PAGE_SIZE
  const [{ n: total }] = await ownerDb.select({ n: sql<number>`count(*)::int` }).from(tenants)
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, opts.page ?? 1), pageCount)
  const rows = await ownerDb
    .select({
      id: tenants.id,
      slug: tenants.slug,
      name: tenants.name,
      industry: tenants.industry,
      status: tenants.status,
      createdAt: tenants.createdAt,
      memberCount: sql<number>`count(distinct ${memberships.id})`,
    })
    .from(tenants)
    .leftJoin(memberships, eq(memberships.tenantId, tenants.id))
    .groupBy(tenants.id)
    .orderBy(desc(tenants.createdAt), asc(tenants.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
  return { rows, total, page, pageSize, pageCount }
}

export async function getCompany(id: string) {
  await requirePlatformAdmin()
  const [tenant] = await ownerDb.select().from(tenants).where(eq(tenants.id, id)).limit(1)
  if (!tenant) return null

  const [branch] = await ownerDb
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(eq(branches.tenantId, id))
    .orderBy(desc(branches.isPrimary))
    .limit(1)

  const members = await ownerDb
    .select({
      id: memberships.id,
      role: memberships.role,
      status: memberships.status,
      fullName: memberships.fullName,
      email: users.email,
      userId: users.id,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.tenantId, id))
    .orderBy(desc(memberships.role))

  return { tenant, branch, members }
}
