/**
 * Roster UI, static-markup render (no browser, no database): the weekly grid,
 * month overview, board chrome and every panel's first paint.
 *
 *   - Weekly Off and Unassigned look different; cancelled and conflicting
 *     shifts are marked
 *   - read-only users get no add / edit controls
 *   - metrics, filters, view switch and actions render from the data given
 *   - empty states
 *   - form panels: fields, validation hints, recurring day pickers
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-roster-render.tsx
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { ConfirmDialogProvider } from '../components/ui/ConfirmDialog'
import { RosterGrid } from '../components/roster/RosterGrid'
import { MonthOverview } from '../components/roster/MonthOverview'
import { RosterBoard } from '../components/roster/RosterBoard'
import { ShiftPanel } from '../components/roster/ShiftPanel'
import { TemplatesPanel } from '../components/roster/TemplatesPanel'
import { BulkDialog } from '../components/roster/BulkDialog'
import type { BoardMember, BoardRecurring, BoardShift, BoardTemplate, RosterBoard as Board } from '../lib/roster/data'

let pass = 0
let fail = 0
const check = (l: string, c: boolean, got?: unknown) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}${c ? '' : `  (got: ${String(got).slice(0, 300)})`}`)
  if (c) pass++
  else fail++
}
const count = (html: string, needle: string) => html.split(needle).length - 1

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as AppRouterInstance
const wrap = (node: React.ReactNode) => renderToStaticMarkup(<AppRouterContext.Provider value={router}><ConfirmDialogProvider>{node}</ConfirmDialogProvider></AppRouterContext.Provider>)

const days = ['2045-03-06', '2045-03-07', '2045-03-08', '2045-03-09', '2045-03-10', '2045-03-11', '2045-03-12']
const members: BoardMember[] = [
  { id: 'm1', name: 'Vaishnav Rao', email: 'v@x.test', role: 'cashier', branchId: 'b1' },
  { id: 'm2', name: 'Asha Menon', email: null, role: 'manager', branchId: null },
]
const base = { source: 'manual' as const, breakMinutes: 0, templateId: null, note: null, overrideReason: null, recurringScheduleId: null, conflict: false, status: 'scheduled' as const }
const shifts: BoardShift[] = [
  { ...base, id: 's1', membershipId: 'm1', shiftDate: days[0], kind: 'work', type: 'morning', name: 'Morning Shift', starts: '09:00', ends: '17:00', breakMinutes: 30 },
  { ...base, id: 's2', membershipId: 'm1', shiftDate: days[1], kind: 'work', type: 'night', name: 'Night Shift', starts: '22:00', ends: '06:00', conflict: true },
  { ...base, id: 's3', membershipId: 'm1', shiftDate: days[5], kind: 'weekly_off', type: null, name: 'Weekly off', starts: null, ends: null },
  { ...base, id: 's4', membershipId: 'm2', shiftDate: days[0], kind: 'work', type: 'evening', name: 'Evening Shift', starts: '14:00', ends: '22:00', status: 'cancelled' },
  { ...base, id: 's5', membershipId: 'm2', shiftDate: days[2], kind: 'work', type: 'morning', name: 'Morning Shift', starts: '09:00', ends: '17:00', recurringScheduleId: 'r1', source: 'recurring' },
]
const templates: BoardTemplate[] = [
  { id: 't1', branchId: null, name: 'Morning Shift', type: 'morning', starts: '09:00', ends: '17:00', breakMinutes: 30, breakPaid: false, description: null, color: null, isActive: true },
  { id: 't2', branchId: 'b1', name: 'Night Shift', type: 'night', starts: '22:00', ends: '06:00', breakMinutes: 0, breakPaid: false, description: null, color: '#112233', isActive: false },
]
const recurring: BoardRecurring[] = [
  { id: 'r1', membershipId: 'm1', branchId: 'b1', effectiveFrom: '2045-03-06', effectiveTo: null, status: 'active', note: null, days: [{ weekday: 1, kind: 'shift', templateId: 't1' }, { weekday: 6, kind: 'off', templateId: null }] },
  { id: 'r2', membershipId: 'm2', branchId: 'b1', effectiveFrom: '2045-01-01', effectiveTo: '2045-02-01', status: 'ended', note: null, days: [{ weekday: 1, kind: 'off', templateId: null }] },
]
const board: Board = {
  branch: { id: 'b1', name: 'Main Branch', timezone: 'Asia/Kolkata' },
  branches: [{ id: 'b1', name: 'Main Branch' }, { id: 'b2', name: 'Second' }],
  members, shifts, templates, recurring,
  metrics: { totalEmployees: 2, assignedShifts: 4, unassignedEmployees: 0, weeklyOff: 1, conflicts: 1 },
}
const boardProps = { board, view: 'week' as const, anchor: days[0], days, weekStart: days[0], today: days[1], prev: '2045-02-27', next: '2045-03-13', canEdit: true, exportHref: '/dashboard/roster/export?x=1' }

console.log('── weekly grid ──')
const grid = renderToStaticMarkup(<RosterGrid days={days} today={days[1]} members={members} shifts={shifts} canEdit />)
check('employees are listed with name and designation', grid.includes('Vaishnav Rao') && grid.includes('Cashier') && grid.includes('Asha Menon'), grid.slice(0, 200))
check('Monday to Sunday headers', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].every((d) => grid.includes(`>${d}<`)))
check('shift cards show name and times, no break', grid.includes('Morning Shift') && grid.includes('9:00 AM – 5:00 PM') && !grid.includes('break'))
check('overnight shift shows its start and end', grid.includes('10:00 PM – 6:00 AM'))
check('weekly off is rendered as its own card', grid.includes('Weekly off'))
check('unassigned cells are labelled and distinct from weekly off', grid.includes('Unassigned') && count(grid, '>Weekly off<') >= 1)
check('a cancelled shift is marked', grid.includes('Cancelled') && grid.includes('line-through'))
check('a conflicting shift shows the warning marker', grid.includes('Overlaps another shift'))
check('a recurring shift shows the recurring marker', grid.includes('From a recurring schedule'))
check('morning / evening / night / off use different colours', grid.includes('bg-emerald-500/10') && grid.includes('bg-rose-500/10') && grid.includes('bg-muted'))
check('the employee column and date header are sticky', grid.includes('sticky left-0') && grid.includes('sticky top-0'))
check('today is highlighted', grid.includes('bg-primary text-primary-foreground'))
check('managers get add controls per cell', grid.includes('Add shift for Vaishnav Rao on 2045-03-08'))
check('the phone layout has a day picker', grid.includes('role="tablist"') && grid.includes('md:hidden'))

const ro = renderToStaticMarkup(<RosterGrid days={days} today={days[1]} members={[members[0]]} shifts={shifts.filter((s) => s.membershipId === 'm1')} canEdit={false} />)
check('read-only: no add or edit controls', !ro.includes('Add shift for') && !ro.includes('Add another shift') && !ro.includes('hover:shadow-sm'))
check('read-only still shows the shifts', ro.includes('Morning Shift'))

const empty = renderToStaticMarkup(<RosterGrid days={days} today={days[1]} members={[]} shifts={[]} canEdit />)
check('empty state when no employees match', empty.includes('No employees to schedule'))

console.log('\n── month overview ──')
const month = renderToStaticMarkup(<MonthOverview days={days} anchor="2045-03-06" today={days[1]} shifts={shifts} />)
check('counts people working each day', month.includes('1 working'))
check('counts weekly offs and conflicts', month.includes('1 off') && month.includes('1 in conflict'))
check('days without shifts show a dash', month.includes('—'))
check('a cancelled shift is not counted as working', !month.includes('2 working'))

console.log('\n── board ──')
const html = wrap(<RosterBoard {...boardProps} />)
check('branch and week range are shown', html.includes('Mar 6 – Mar 12, 2045'))
check('branch selector appears when there are several branches', html.includes('aria-label="Branch"'))
check('week / month / day selector', html.includes('aria-label="View"') && html.includes('>week<') && html.includes('>month<') && html.includes('>day<'))
check('previous, today and next controls', html.includes('Previous week') && html.includes('>Today<') && html.includes('Next week') && html.includes('Go to date'))
check('all four summary cards from the data', ['Total employees', 'Assigned shifts', 'Unassigned employees', 'Scheduling conflicts'].every((l) => html.includes(l)))
check('metric values come from the data', html.includes('>4<') && html.includes('>2<'))
check('manager actions', ['Add shift', 'Bulk assign', 'Shift settings', 'Export CSV'].every((l) => html.includes(l)))
check('search and designation / shift filters', html.includes('Search employees') && html.includes('Filter by designation') && html.includes('Filter by shift'))
check('legend explains unassigned is not absence', html.includes('not an absence'))
const viewer = wrap(<RosterBoard {...boardProps} canEdit={false} exportHref={null} board={{ ...board, members: [members[0]], templates: [], recurring: [] }} />)
check('non-managers get no actions, filters or export', !viewer.includes('Bulk assign') && !viewer.includes('Export CSV') && !viewer.includes('Filter by designation'))
const monthBoard = wrap(<RosterBoard {...boardProps} view="month" />)
check('month view renders the overview instead of the grid', monthBoard.includes('in conflict') && !monthBoard.includes('Add shift for'))

console.log('\n── panels ──')
const noop = () => {}
const sp = wrap(<ShiftPanel state={{ shift: null, membershipId: 'm1', date: days[2] }} branchId="b1" members={members} templates={templates} today={days[1]} onClose={noop} onSaved={noop} />)
check('add shift: preselects employee and date', sp.includes('Add shift') && sp.includes('value="2045-03-08"') && /<option value="m1" selected/.test(sp), sp.slice(0, 400))
check('add shift: fields', ['Employee', 'Date', 'Shift', 'Starts', 'Ends', 'Notes (optional)', 'Save shift', 'Cancel'].every((l) => sp.includes(l)))
check('add shift: lists active templates, not inactive ones', sp.includes('Morning Shift (09:00–17:00)') && !sp.includes('Night Shift (22:00–06:00)'))
check('add shift: no weekly off switch', !sp.includes('Weekly off') && !sp.includes('Working shift'))
check('add shift: no delete / history on a new shift', !sp.includes('>Delete<') && !sp.includes('Show history'))
const ep = wrap(<ShiftPanel state={{ shift: shifts[0], membershipId: 'm1', date: days[0] }} branchId="b1" members={members} templates={templates} today={days[1]} onClose={noop} onSaved={noop} />)
check('edit shift: past shifts are locked with a message', ep.includes('Past shifts are locked') && ep.includes('disabled'))
const ep2 = wrap(<ShiftPanel state={{ shift: { ...shifts[4], shiftDate: days[2] }, membershipId: 'm2', date: days[2] }} branchId="b1" members={members} templates={templates} today={days[1]} onClose={noop} onSaved={noop} />)
check('edit shift: future shift shows cancel, delete and history', ep2.includes('Edit shift') && ep2.includes('Cancel shift') && ep2.includes('>Delete<') && ep2.includes('Show history'))
check('edit shift: times prefilled and duration shown', ep2.includes('value="09:00"') && ep2.includes('8h'))

const tp = wrap(<TemplatesPanel branchId="b1" templates={templates} onClose={noop} onChanged={noop} />)
check('templates: lists them with times', tp.includes('Morning Shift') && tp.includes('9:00 AM – 5:00 PM'))
check('templates: inactive ones are marked and can be activated', tp.includes('Inactive') && tp.includes('Activate') && tp.includes('Deactivate'))
check('templates: create and edit actions', tp.includes('New shift') && tp.includes('Edit Morning Shift'))
const tpEmpty = wrap(<TemplatesPanel branchId="b1" templates={[]} onClose={noop} onChanged={noop} />)
check('templates: empty state', tpEmpty.includes('No shifts yet'))


const bd = wrap(<BulkDialog branchId="b1" defaultFrom={days[0]} members={members} templates={templates} onClose={noop} onDone={noop} />)
check('bulk: employee picker, dates, weekdays, shift, preview', ['Search employees', 'From', 'To', 'Days of the week', 'Preview', 'Select all'].every((l) => bd.includes(l)) && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].every((d) => bd.includes(`>${d}<`)))
check('bulk: weekdays Mon–Fri preselected, weekend not', count(bd, 'aria-pressed="true"') === 5)
check('bulk: offers only active shifts', bd.includes('Morning Shift (09:00–17:00)') && !bd.includes('Night Shift (22:00–06:00)') && !bd.includes('>Weekly off<'))


console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
