import 'server-only'
import { and, asc, eq, ilike, or, sql, type SQL } from 'drizzle-orm'
import { withUser } from '@/db'
import { tasks, memberships } from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'

export const TASKS_PAGE_SIZE = 25

export type TaskStatus = 'open' | 'in_progress' | 'done'
export const TASK_STATUSES: readonly TaskStatus[] = ['open', 'in_progress', 'done']

export type TaskListOpts = { q?: string; status?: TaskStatus; page?: number; pageSize?: number }

/** Counts per status across the whole scope — ignoring the search and status filter. */
export type TaskStats = { total: number; open: number; inProgress: number; done: number }

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

function searchFilter(q: string | undefined): SQL | undefined {
  const term = q?.trim()
  if (!term) return undefined
  const like = `%${escapeLike(term)}%`
  return or(ilike(tasks.title, like), ilike(tasks.description, like))
}

/**
 * One page of tasks plus stat counts for the whole scope. `scope` is the base
 * predicate (the tenant, optionally narrowed to one assignee); search and
 * status narrow only the rows, never the stats, so the cards stay stable while
 * the table is filtered.
 */
async function pageTasks(ctx: ActiveContext, scope: SQL, opts: TaskListOpts) {
  const pageSize = opts.pageSize ?? TASKS_PAGE_SIZE
  const where = and(scope, searchFilter(opts.q), opts.status ? eq(tasks.status, opts.status) : undefined)

  return withUser(ctx.user.id, async (tx) => {
    const [counts] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        open: sql<number>`count(*) filter (where ${tasks.status} = 'open')::int`,
        inProgress: sql<number>`count(*) filter (where ${tasks.status} = 'in_progress')::int`,
        done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int`,
      })
      .from(tasks)
      .where(scope)
    const stats: TaskStats = counts

    const [{ n: total }] = await tx.select({ n: sql<number>`count(*)::int` }).from(tasks).where(where)
    const pageCount = Math.max(1, Math.ceil(total / pageSize))
    const page = Math.min(Math.max(1, opts.page ?? 1), pageCount)

    const rows = await tx
      .select({
        id: tasks.id,
        branchId: tasks.branchId,
        title: tasks.title,
        description: tasks.description,
        assignedTo: tasks.assignedTo,
        assigneeName: memberships.fullName,
        status: tasks.status,
        dueDate: tasks.dueDate,
        createdBy: tasks.createdBy,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .leftJoin(memberships, eq(memberships.id, tasks.assignedTo))
      .where(where)
      .orderBy(asc(tasks.dueDate), asc(tasks.createdAt), asc(tasks.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    return { rows, stats, total, page, pageSize, pageCount }
  })
}

/** Tenant tasks, with the assignee's name — the manager's board. */
export function listTasks(ctx: ActiveContext, opts: TaskListOpts = {}) {
  return pageTasks(ctx, eq(tasks.tenantId, ctx.tenant.id), opts)
}

/** The signed-in member's own assigned tasks. */
export function listMyTasks(ctx: ActiveContext, opts: TaskListOpts = {}) {
  return pageTasks(ctx, and(eq(tasks.tenantId, ctx.tenant.id), eq(tasks.assignedTo, ctx.membershipId))!, opts)
}
