import { getActiveContext } from '@/lib/tenant/context'
import { requireFeaturePage } from '@/lib/platform/entitlement-guard'
import { PageHeader } from '@/components/ui/PageHeader'
import { isManager } from '@/lib/auth/roles'
import { getPrimaryBranch } from '@/lib/attendance/data'
import { getRosterBoard } from '@/lib/roster/data'
import { todayInZone } from '@/lib/booking/time'
import { addDaysISO, datesInRange, isValidDate, weekStartOf } from '@/lib/roster/rules'
import { RosterBoard, type RosterView } from '@/components/roster/RosterBoard'

type Search = { date?: string; view?: string; branch?: string }

/** First day of the month containing `date`, moved by `months`. */
function monthFirst(date: string, months = 0): string {
  const [y, m] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + months, 1))
  return t.toISOString().slice(0, 10)
}

export default async function RosterPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  await requireFeaturePage(ctx, 'module.roster')
  const sp = await searchParams
  const today = todayInZone(ctx.tenant.timezone)
  const anchor = sp.date && isValidDate(sp.date) ? sp.date : today
  const view: RosterView = sp.view === 'month' || sp.view === 'day' ? sp.view : 'week'

  const primary = await getPrimaryBranch(ctx)
  if (!primary) return <div className="p-6 text-sm text-muted-foreground">No branch configured.</div>

  let from: string
  let to: string
  let prev: string
  let next: string
  if (view === 'day') {
    from = to = anchor
    prev = addDaysISO(anchor, -1)
    next = addDaysISO(anchor, 1)
  } else if (view === 'month') {
    const first = monthFirst(anchor)
    const lastOfMonth = addDaysISO(monthFirst(anchor, 1), -1)
    from = weekStartOf(first)
    to = addDaysISO(weekStartOf(lastOfMonth), 6)
    prev = monthFirst(anchor, -1)
    next = monthFirst(anchor, 1)
  } else {
    from = weekStartOf(anchor)
    to = addDaysISO(from, 6)
    prev = addDaysISO(anchor, -7)
    next = addDaysISO(anchor, 7)
  }

  const wanted = sp.branch && /^[0-9a-f-]{36}$/i.test(sp.branch) ? sp.branch : (ctx.branchId ?? primary.id)
  const board = (await getRosterBoard(ctx, wanted, from, to)) ?? (await getRosterBoard(ctx, primary.id, from, to))
  if (!board) return <div className="p-6 text-sm text-muted-foreground">No branch configured.</div>

  const canEdit = isManager(ctx.role)
  const exportHref = canEdit
    ? `/dashboard/roster/export?${new URLSearchParams({ branch: board.branch.id, from, to }).toString()}`
    : null

  return (
    <div className="px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        title="Roster"
        description={
          canEdit
            ? 'Plan who works when. Set a weekly pattern once, then adjust individual days as needed.'
            : 'Your upcoming shifts.'
        }
      />
      <RosterBoard
        board={board}
        view={view}
        anchor={anchor}
        days={datesInRange(from, to)}
        weekStart={weekStartOf(anchor)}
        today={today}
        prev={prev}
        next={next}
        canEdit={canEdit}
        exportHref={exportHref}
      />
    </div>
  )
}
