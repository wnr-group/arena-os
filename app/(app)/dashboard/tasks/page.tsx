import { getActiveContext } from '@/lib/tenant/context'
import { PageHeader } from '@/components/ui/PageHeader'
import { isManager } from '@/lib/auth/roles'
import { listTasks, listMyTasks, TASK_STATUSES, type TaskStatus } from '@/lib/tasks/data'
import { listActiveMembers } from '@/lib/memberships/data'
import { TasksView } from '@/components/tasks/TasksView'

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>
}) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  const manager = isManager(ctx.role)

  const sp = await searchParams
  const q = sp.q?.trim() ?? ''
  const status = TASK_STATUSES.find((s): s is TaskStatus => s === sp.status)
  const opts = { q, status, page: Number(sp.page) || 1 }

  const members = manager ? await listActiveMembers(ctx) : []
  const { rows, stats, ...paging } = manager ? await listTasks(ctx, opts) : await listMyTasks(ctx, opts)
  const tasks = rows.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    assignedTo: manager ? t.assignedTo : ctx.membershipId,
    assigneeName: manager ? t.assigneeName : null,
    status: t.status,
    dueDate: t.dueDate,
  }))

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Tasks"
        description={manager ? 'Assign work to your team and track what is done, in progress or overdue.' : 'The tasks assigned to you. Update the status as you work through them.'}
      />
      <TasksView
        isManagerView={manager}
        currentMembershipId={ctx.membershipId}
        members={members.map((m) => ({ id: m.id, name: m.fullName || m.email || 'Unnamed' }))}
        tasks={tasks}
        stats={stats}
        query={{ q, status: status ?? 'all' }}
        paging={paging}
      />
    </div>
  )
}
