import { NextResponse, type NextRequest } from 'next/server'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { getRosterBoard, type BoardShift, type RosterBoard } from '@/lib/roster/data'
import { isValidDate, validateDateRange } from '@/lib/roster/rules'
import { csvDownloadHeaders, neutralizeFormula, toCsv, UTF8_BOM, type CsvColumn } from '@/lib/reports/csv'

/** Roster export: one row per shift or weekly off in the range, managers only. */
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const ctx = await getActiveContext()
  if (!ctx) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 })
  if (!isManager(ctx.role)) return NextResponse.json({ error: 'Only owners and managers can export the roster.' }, { status: 403 })

  const sp = request.nextUrl.searchParams
  const branch = sp.get('branch') ?? ''
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(branch) || !isValidDate(from) || !isValidDate(to)) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const rangeError = validateDateRange(from, to)
  if (rangeError) return NextResponse.json({ error: rangeError }, { status: 400 })

  const board = await getRosterBoard(ctx, branch, from, to)
  if (!board) return NextResponse.json({ error: 'Branch not found.' }, { status: 404 })

  const nameOf = (b: RosterBoard, id: string) => b.members.find((m) => m.id === id)
  const rows = board.shifts.filter((s) => nameOf(board, s.membershipId))
  const columns: CsvColumn<BoardShift>[] = [
    { header: 'Date', value: (s) => s.shiftDate },
    { header: 'Employee', value: (s) => neutralizeFormula(nameOf(board, s.membershipId)?.name) },
    { header: 'Designation', value: (s) => nameOf(board, s.membershipId)?.role },
    { header: 'Day type', value: (s) => (s.kind === 'weekly_off' ? 'Weekly off' : 'Shift') },
    { header: 'Shift', value: (s) => neutralizeFormula(s.name) },
    { header: 'Start', value: (s) => s.starts },
    { header: 'End', value: (s) => s.ends },
    { header: 'Status', value: (s) => s.status },
    { header: 'Source', value: (s) => s.source },
    { header: 'Conflict', value: (s) => (s.conflict ? 'Yes' : '') },
    { header: 'Notes', value: (s) => neutralizeFormula(s.note) },
  ]
  const body = UTF8_BOM + toCsv(rows, columns)
  return new Response(body, { headers: csvDownloadHeaders(`roster-${board.branch.name.replace(/\s+/g, '-')}-${from}-to-${to}.csv`) })
}
