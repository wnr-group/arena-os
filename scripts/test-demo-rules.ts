import assert from 'node:assert/strict'
import { findSlot, slotsForDate, type DemoSettings, type SlotContext } from '../lib/demo/slots'
import { layoutLanes, rangeFor, startOfWeek, step, weekdayOf } from '../lib/demo/calendar'
import { NEXT_STATUSES } from '../lib/demo/constants'
import { safeNext } from '../lib/auth/next'
import { zonedTimeToUtc } from '../lib/booking/time'

/**
 * Pure rules behind "Book a demo": slot generation (hours, days, buffer, notice, horizon, blocks, clashes),
 * calendar arithmetic, the status graph and the post-login redirect guard. No database.
 */

const TZ = 'Asia/Kolkata'
const base: DemoSettings = {
  timezone: TZ,
  workingDays: [1, 2, 3, 4, 5], // Mon–Fri
  workStart: '10:00',
  workEnd: '12:00',
  durationMinutes: 15,
  bufferMinutes: 0,
  minNoticeHours: 2,
  maxAdvanceDays: 30,
}
// Sunday 2030-01-06 09:00 IST: far enough in the future that "today" is stable for every date below.
const now = zonedTimeToUtc('2030-01-06', '09:00', TZ)
const ctx = (over: Partial<SlotContext> = {}): SlotContext => ({ now, blockedDates: new Set(), blockedSlots: [], repHours: null, busy: [], ...over })
const times = (date: string, s = base, c = ctx()) => slotsForDate(date, s, c).map((x) => x.time)

// 2030-01-07 is a Monday.
assert.equal(weekdayOf('2030-01-07'), 1)

// ── hours & grid ─────────────────────────────────────────────────────────────
assert.deepEqual(times('2030-01-07'), ['10:00', '10:15', '10:30', '10:45', '11:00', '11:15', '11:30', '11:45'], '15-minute grid across 10–12')
assert.deepEqual(times('2030-01-06'), [], 'Sunday is not a working day')
assert.deepEqual(times('2030-01-07', { ...base, workEnd: '10:20' }), ['10:00'], 'a slot must finish inside working hours')

// ── buffer: slots sit duration + buffer apart ────────────────────────────────
assert.deepEqual(times('2030-01-07', { ...base, bufferMinutes: 15, workEnd: '11:00' }), ['10:00', '10:30'])

// ── minimum notice ───────────────────────────────────────────────────────────
// now = Mon 09:00 IST on the day itself, 2h notice → earliest 11:00.
const monMorning = zonedTimeToUtc('2030-01-07', '09:00', TZ)
assert.deepEqual(times('2030-01-07', base, ctx({ now: monMorning })), ['11:00', '11:15', '11:30', '11:45'])
assert.equal(times('2030-01-07', { ...base, minNoticeHours: 0 }, ctx({ now: zonedTimeToUtc('2030-01-07', '10:20', TZ) })).includes('10:15'), false, 'a slot that has started is gone')

// ── booking horizon & past dates ─────────────────────────────────────────────
assert.deepEqual(times('2030-01-04'), [], 'a past date has no slots')
assert.ok(times('2030-02-05', { ...base, maxAdvanceDays: 31 }).length > 0, 'inside the window')
assert.deepEqual(times('2030-02-07', { ...base, maxAdvanceDays: 31 }), [], 'beyond the window')

// ── blocked dates / ranges ───────────────────────────────────────────────────
assert.deepEqual(times('2030-01-07', base, ctx({ blockedDates: new Set(['2030-01-07']) })), [])
assert.deepEqual(times('2030-01-07', base, ctx({ blockedSlots: [{ start: '10:30', end: '11:30' }] })), ['10:00', '10:15', '11:30', '11:45'])

// ── clashes with an existing demo hold ───────────────────────────────────────
const at = (t: string) => zonedTimeToUtc('2030-01-07', t, TZ)
const busy = [{ start: at('10:15'), holdEnd: at('10:30') }]
assert.equal(times('2030-01-07', base, ctx({ busy })).includes('10:15'), false, 'the booked slot is not offered')
assert.equal(times('2030-01-07', base, ctx({ busy })).includes('10:00'), true, 'the slot before is still free')
assert.equal(times('2030-01-07', base, ctx({ busy })).includes('10:30'), true, 'the slot after is still free')
// With a 15-minute buffer the demo at 10:15 holds until 10:45, so 10:30 is no longer valid.
const buf = { ...base, bufferMinutes: 15 }
const busyBuf = [{ start: at('10:15'), holdEnd: at('10:45') }]
// Grid is 10:00 / 10:30 / 11:00 / 11:30; the 10:15–10:45 hold overlaps both the 10:00 and 10:30 holds.
assert.deepEqual(times('2030-01-07', buf, ctx({ busy: busyBuf })), ['11:00', '11:30'])

// ── representative hours override the global hours ───────────────────────────
const repHours = [{ dayOfWeek: 1, start: '11:00', end: '11:30' }]
assert.deepEqual(times('2030-01-07', base, ctx({ repHours })), ['11:00', '11:15'])
assert.deepEqual(times('2030-01-08', base, ctx({ repHours })), [], 'a rep with hours but none on Tuesday takes no demos that day')

// ── findSlot is the server's authority ───────────────────────────────────────
assert.ok(findSlot('2030-01-07', '10:15', base, ctx()), 'a listed slot is accepted')
assert.equal(findSlot('2030-01-07', '10:10', base, ctx()), null, 'an off-grid time is refused')
assert.equal(findSlot('2030-01-07', '09:00', base, ctx()), null, 'outside working hours is refused')
assert.equal(findSlot('2030-01-07', '10:15', base, ctx({ busy })), null, 'a taken slot is refused')
const s = findSlot('2030-01-07', '10:15', base, ctx())!
assert.equal(s.end.getTime() - s.start.getTime(), 15 * 60_000)
assert.equal(s.start.toISOString(), '2030-01-07T04:45:00.000Z', '10:15 IST is 04:45 UTC')

// ── calendar arithmetic ──────────────────────────────────────────────────────
assert.equal(startOfWeek('2030-01-09'), '2030-01-06', 'weeks start on Sunday')
assert.deepEqual(rangeFor('day', '2030-01-09'), { from: '2030-01-09', to: '2030-01-10' })
assert.deepEqual(rangeFor('week', '2030-01-09'), { from: '2030-01-06', to: '2030-01-13' })
assert.deepEqual(rangeFor('month', '2030-01-09'), { from: '2029-12-30', to: '2030-02-10' }, 'a month grid is six whole weeks')
assert.equal(step('month', '2030-01-31', 1), '2030-02-01')
assert.equal(step('month', '2030-01-15', -1), '2029-12-01')
assert.equal(step('week', '2030-01-09', 1), '2030-01-16')

// ── overlapping events get side-by-side lanes ────────────────────────────────
const lanes = layoutLanes([
  { id: 'a', startMin: 600, endMin: 615 },
  { id: 'b', startMin: 600, endMin: 615 },
  { id: 'c', startMin: 700, endMin: 715 },
])
const byId = Object.fromEntries(lanes.map((l) => [l.id, l]))
assert.equal(byId.a.lanes, 2)
assert.equal(byId.b.lanes, 2)
assert.notEqual(byId.a.lane, byId.b.lane)
assert.equal(byId.c.lanes, 1, 'a lone event is full width')

// ── status graph ─────────────────────────────────────────────────────────────
assert.deepEqual(NEXT_STATUSES.pending, ['confirmed', 'cancelled'])
for (const closed of ['completed', 'cancelled', 'no_show'] as const) assert.deepEqual(NEXT_STATUSES[closed], [], `${closed} is final`)
assert.ok(NEXT_STATUSES.confirmed.includes('rescheduled') && NEXT_STATUSES.rescheduled.includes('rescheduled'))
assert.ok(!NEXT_STATUSES.pending.includes('completed'), 'a request cannot be completed before it is confirmed')

// ── post-login redirect guard ────────────────────────────────────────────────
assert.equal(safeNext('/?demo=1'), '/?demo=1')
assert.equal(safeNext('/demo/DEMO-ABC234'), '/demo/DEMO-ABC234')
for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '', 'evil', '/a\nb', undefined, 42, '/' + 'x'.repeat(250)]) {
  assert.equal(safeNext(bad), null, `refuses ${JSON.stringify(bad)}`)
}

console.log('demo rules: all checks passed')
