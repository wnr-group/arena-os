'use server'

import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@/db'
import { tasks } from '@/db/schema'
import { requireContext, requireManager, AuthError } from '@/lib/auth/guard'
import { EntitlementError, requireEntitlement } from '@/lib/platform/entitlement-guard'
import { isManager } from '@/lib/auth/roles'
import { zodErrorMessage } from '@/lib/utils/errors'

type Result = { error?: string; id?: string }

function fail(e: unknown): Result {
  if (e instanceof EntitlementError) return { error: e.message }
  if (e instanceof AuthError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  return { error: e instanceof Error ? e.message : 'Something went wrong.' }
}

const taskInput = z.object({
  branchId: z.string().uuid().optional(),
  title: z.string().trim().min(1, 'Title is required'),
  description: z.string().trim().optional(),
  // Union with '' (rather than plain .optional()) lets an edit explicitly clear the
  // field: undefined means "don't touch" (see updateTask's `!== undefined` guards),
  // '' means "set to null".
  assignedTo: z.union([z.string().uuid(), z.literal('')]).optional(),
  dueDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional(),
})

export async function createTask(input: z.input<typeof taskInput>): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.tasks')
    const v = taskInput.parse(input)

    const [task] = await withUser(ctx.user.id, (tx) =>
      tx
        .insert(tasks)
        .values({
          tenantId: ctx.tenant.id,
          branchId: v.branchId || null,
          title: v.title,
          description: v.description || null,
          assignedTo: v.assignedTo || null,
          dueDate: v.dueDate || null,
          createdBy: ctx.membershipId,
        })
        .returning({ id: tasks.id }),
    )

    return { id: task.id }
  } catch (e) {
    return fail(e)
  }
}

const updateInput = taskInput.partial().extend({ id: z.string().uuid() })

/** Manager edit: retitle, reassign, reschedule. */
export async function updateTask(input: z.input<typeof updateInput>): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.tasks')
    const v = updateInput.parse(input)

    await withUser(ctx.user.id, (tx) =>
      tx
        .update(tasks)
        .set({
          ...(v.title !== undefined && { title: v.title }),
          ...(v.description !== undefined && { description: v.description || null }),
          ...(v.branchId !== undefined && { branchId: v.branchId || null }),
          ...(v.assignedTo !== undefined && { assignedTo: v.assignedTo || null }),
          ...(v.dueDate !== undefined && { dueDate: v.dueDate || null }),
        })
        .where(and(eq(tasks.id, v.id), eq(tasks.tenantId, ctx.tenant.id))),
    )

    return {}
  } catch (e) {
    return fail(e)
  }
}

/** Status moves: the assignee tracking their own work, or a manager overseeing the board. */
export async function updateTaskStatus(id: string, status: 'open' | 'in_progress' | 'done'): Promise<Result> {
  try {
    const ctx = await requireContext()
      await requireEntitlement(ctx, 'module.tasks')

    await withUser(ctx.user.id, async (tx) => {
      const [task] = await tx
        .select({ assignedTo: tasks.assignedTo })
        .from(tasks)
        .where(and(eq(tasks.id, id), eq(tasks.tenantId, ctx.tenant.id)))
        .limit(1)
      if (!task) throw new Error('Task not found.')
      if (task.assignedTo !== ctx.membershipId && !isManager(ctx.role)) {
        throw new AuthError('Only the assignee or a manager can update this task.')
      }
      await tx.update(tasks).set({ status }).where(eq(tasks.id, id))
    })

    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function deleteTask(id: string): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.tasks')
    await withUser(ctx.user.id, (tx) => tx.delete(tasks).where(and(eq(tasks.id, id), eq(tasks.tenantId, ctx.tenant.id))))
    return {}
  } catch (e) {
    return fail(e)
  }
}
