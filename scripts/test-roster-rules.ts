/**
 * Roster rules — the pure date/time and conflict logic (no database). Covers
 * overnight shifts, overlap boundaries, ISO weeks across month/year/leap/DST
 * edges, candidate evaluation and recurring-range intersection.
 *
 *   npx tsx scripts/test-roster-rules.ts
 */
import {
  addDaysISO,
  dateRangesIntersect,
  datesInRange,
  evaluateCandidate,
  findOverlappingShiftIds,
  formatTime12,
  hasError,
  inferShiftType,
  intervalsOverlap,
  isOvernight,
  isoWeekday,
  shiftDurationMinutes,
  shiftInterval,
  validateDateRange,
  validateShiftTimes,
  weekStartOf,
  warningsOf,
  type ShiftLike,
} from '../lib/roster/rules'

let pass = 0
let fail = 0
const check = (l: string, c: boolean, got?: unknown) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}${c ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (c) pass++
  else fail++
}

console.log('── durations & overnight ──')
check('9–17 is 8h', shiftDurationMinutes('09:00', '17:00') === 480)
check('22–06 is 8h and overnight', shiftDurationMinutes('22:00', '06:00') === 480 && isOvernight('22:00', '06:00'))
check('09–17 is not overnight', !isOvernight('09:00', '17:00'))
check('a shift crossing midnight by a minute', shiftDurationMinutes('23:59', '00:01') === 2)
check('same start and end is zero length', shiftDurationMinutes('09:00', '09:00') === 0)
check('malformed time → 0 / error', shiftDurationMinutes('9am', '5pm') === 0 && validateShiftTimes('9am', '5pm') !== null)
check('valid times pass', validateShiftTimes('09:00', '17:00', 30) === null)
check('start === end refused', validateShiftTimes('09:00', '09:00') !== null)
check('over 16h refused', validateShiftTimes('01:00', '23:00') !== null)
check('exactly 16h allowed', validateShiftTimes('06:00', '22:00') === null)
check('break as long as the shift refused', validateShiftTimes('09:00', '10:00', 60) !== null)
check('negative / fractional break refused', validateShiftTimes('09:00', '17:00', -5) !== null && validateShiftTimes('09:00', '17:00', 1.5) !== null)
check('24:00 is not a time', validateShiftTimes('09:00', '24:00') !== null)
check('12-hour formatting', formatTime12('00:00') === '12:00 AM' && formatTime12('12:30') === '12:30 PM' && formatTime12('14:00') === '2:00 PM' && formatTime12('23:05') === '11:05 PM')
check('colour family from start time', inferShiftType('06:00') === 'morning' && inferShiftType('14:00') === 'evening' && inferShiftType('22:00') === 'night')

console.log('\n── weeks & dates (no timezone involved) ──')
check('2045-03-12 is a Sunday → 7', isoWeekday('2045-03-12') === 7)
check('Monday is 1', isoWeekday('2045-03-13') === 1)
check('week starts Monday', weekStartOf('2045-03-12') === '2045-03-06' && weekStartOf('2045-03-06') === '2045-03-06')
check('week across a year end', weekStartOf('2027-01-01') === '2026-12-28')
check('addDays across month, year and leap day', addDaysISO('2027-01-31', 1) === '2027-02-01' && addDaysISO('2026-12-31', 1) === '2027-01-01' && addDaysISO('2028-02-28', 1) === '2028-02-29' && addDaysISO('2027-02-28', 1) === '2027-03-01')
check('addDays backwards', addDaysISO('2027-03-01', -1) === '2027-02-28')
check('addDays over the US DST day keeps whole days', addDaysISO('2045-03-11', 1) === '2045-03-12' && addDaysISO('2045-03-12', 1) === '2045-03-13')
check('range lists every date', datesInRange('2027-02-26', '2027-03-02').length === 5)
check('valid range', validateDateRange('2027-01-01', '2027-01-31') === null)
check('reversed range refused', validateDateRange('2027-01-31', '2027-01-01') !== null)
check('over 92 days refused', validateDateRange('2027-01-01', '2027-06-01') !== null)
check('impossible date refused', validateDateRange('2027-02-30', '2027-03-01') !== null)

console.log('\n── overlap boundaries ──')
const iv = (d: string, s: string, e: string) => shiftInterval(d, s, e)
check('back to back does not overlap', !intervalsOverlap(iv('2027-03-01', '09:00', '17:00'), iv('2027-03-01', '17:00', '21:00')))
check('one minute of overlap does', intervalsOverlap(iv('2027-03-01', '09:00', '17:01'), iv('2027-03-01', '17:00', '21:00')))
check('night shift overlaps next morning’s early shift', intervalsOverlap(iv('2027-03-01', '22:00', '06:00'), iv('2027-03-02', '05:00', '09:00')))
check('…but not one starting when it ends', !intervalsOverlap(iv('2027-03-01', '22:00', '06:00'), iv('2027-03-02', '06:00', '10:00')))
check('night shift does not overlap the same day’s morning', !intervalsOverlap(iv('2027-03-01', '22:00', '06:00'), iv('2027-03-01', '06:00', '10:00')))
check('night shift on the 1st vs night shift on the 2nd', !intervalsOverlap(iv('2027-03-01', '22:00', '06:00'), iv('2027-03-02', '22:00', '06:00')))

const S = (id: string, member: string, d: string, s: string | null, e: string | null, extra: Partial<ShiftLike> = {}) => ({
  id, membershipId: member, shiftDate: d, kind: (s ? 'work' : 'weekly_off') as 'work' | 'weekly_off', status: 'scheduled' as const, starts: s, ends: e, ...extra,
})
const hits = findOverlappingShiftIds([
  S('a', 'm1', '2027-03-01', '09:00', '17:00'),
  S('b', 'm1', '2027-03-01', '16:00', '20:00'),
  S('c', 'm1', '2027-03-01', '20:00', '23:00'),
  S('d', 'm2', '2027-03-01', '09:00', '17:00'),
  S('e', 'm1', '2027-03-02', '09:00', '17:00', { status: 'cancelled' }),
  S('f', 'm1', '2027-03-02', '10:00', '12:00'),
  S('g', 'm3', '2027-03-01', null, null),
])
check('overlapping pair found', hits.has('a') && hits.has('b'))
check('a neighbour that merely touches is not flagged', !hits.has('c'))
check('another employee’s identical shift is not a conflict', !hits.has('d'))
check('a cancelled shift never conflicts', !hits.has('e') && !hits.has('f'))
check('weekly off never conflicts', !hits.has('g'))

console.log('\n── candidate evaluation ──')
const mem = { status: 'active', branchId: 'B1' }
const cand = (extra = {}) => ({ date: '2027-03-01', kind: 'work' as const, starts: '09:00', ends: '17:00', breakMinutes: 0, ...extra })
const codes = (issues: { code: string }[]) => issues.map((i) => i.code).sort().join(',')
check('clean candidate has no issues', evaluateCandidate(cand(), [], mem, 'B1').length === 0)
check('inactive employee is an error', hasError(evaluateCandidate(cand(), [], { status: 'disabled', branchId: 'B1' }, 'B1')))
check('employee of another branch is an error', codes(evaluateCandidate(cand(), [], { status: 'active', branchId: 'B2' }, 'B1')) === 'wrong_branch')
check('an employee with no home branch can work any', evaluateCandidate(cand(), [], { status: 'active', branchId: null }, 'B1').length === 0)
check('identical shift is a duplicate error (not also an overlap)', codes(evaluateCandidate(cand(), [S('x', 'm', '2027-03-01', '09:00', '17:00')], mem, 'B1')) === 'duplicate')
check('overlap is an overridable warning', (() => { const i = evaluateCandidate(cand(), [S('x', 'm', '2027-03-01', '12:00', '20:00')], mem, 'B1'); return !hasError(i) && warningsOf(i).length === 1 && i[0].code === 'overlap' })())
check('a cancelled shift is ignored', evaluateCandidate(cand(), [S('x', 'm', '2027-03-01', '12:00', '20:00', { status: 'cancelled' })], mem, 'B1').length === 0)
check('overnight shift the day before overlaps', codes(evaluateCandidate(cand({ starts: '05:00', ends: '09:00' }), [S('x', 'm', '2027-02-28', '22:00', '06:00')], mem, 'B1')) === 'overlap')
check('a shift on a weekly-off day warns', codes(evaluateCandidate(cand(), [S('x', 'm', '2027-03-01', null, null)], mem, 'B1')) === 'weekly_off_day')
check('weekly off on a day with a shift warns', codes(evaluateCandidate(cand({ kind: 'weekly_off', starts: null, ends: null }), [S('x', 'm', '2027-03-01', '09:00', '17:00')], mem, 'B1')) === 'off_with_shifts')
check('a second weekly off is a duplicate', codes(evaluateCandidate(cand({ kind: 'weekly_off', starts: null, ends: null }), [S('x', 'm', '2027-03-01', null, null)], mem, 'B1')) === 'duplicate')
check('invalid times stop evaluation with one error', codes(evaluateCandidate(cand({ starts: '09:00', ends: '09:00' }), [], mem, 'B1')) === 'invalid_times')
check('invalid times are a hard error, not overridable', hasError(evaluateCandidate(cand({ starts: '09:00', ends: '09:00' }), [], mem, 'B1')))

console.log('\n── recurring ranges ──')
check('open-ended ranges intersect', dateRangesIntersect({ from: '2027-01-01', to: null }, { from: '2030-01-01', to: null }))
check('a closed range before an open one does not', !dateRangesIntersect({ from: '2027-01-01', to: '2027-01-31' }, { from: '2027-02-01', to: null }))
check('touching on one day does intersect', dateRangesIntersect({ from: '2027-01-01', to: '2027-01-31' }, { from: '2027-01-31', to: null }))
check('a range inside another intersects', dateRangesIntersect({ from: '2027-01-10', to: '2027-01-12' }, { from: '2027-01-01', to: '2027-01-31' }))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
