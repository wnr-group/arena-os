/**
 * Roster rules — pure date/time maths and conflict evaluation, no database.
 *
 * Shared by the server services (the authority) and the client (to show the
 * same messages before a save), so the two never disagree.
 *
 * Shift times are wall-clock times in the branch's local day, never instants:
 * "09:00–17:00 on 2045-03-12" means the same thing wherever the browser is, and
 * a DST change never moves a shift. A shift whose end is not after its start
 * ends on the NEXT day (22:00–06:00). To compare shifts across midnight every
 * shift is turned into a minute interval on a continuous day-index timeline.
 */

export const MAX_SHIFT_MINUTES = 16 * 60
export const MAX_RANGE_DAYS = 92

export type ShiftKind = 'work' | 'weekly_off'
export type ShiftCategory = 'morning' | 'evening' | 'night'

export type IssueSeverity = 'error' | 'warning'
export type RosterIssue = {
  code:
    | 'member_inactive'
    | 'wrong_branch'
    | 'invalid_times'
    | 'duplicate'
    | 'overlap'
    | 'weekly_off_day'
    | 'off_with_shifts'
    | 'past_date'
    | 'invalid_range'
  /** Errors block the save; warnings can be overridden with a recorded reason. */
  severity: IssueSeverity
  message: string
}

/** 'HH:MM' or 'HH:MM:SS' → minutes since midnight. NaN when malformed. */
export function toMinutes(time: string): number {
  const m = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(time)
  if (!m) return NaN
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return NaN
  return h * 60 + min
}

/** Normalise a Postgres `time` ('09:00:00') to 'HH:MM'. */
export function hhmm(time: string): string {
  return time.slice(0, 5)
}

/** A shift ends the next day when its end is not after its start. */
export function isOvernight(starts: string, ends: string): boolean {
  return toMinutes(ends) <= toMinutes(starts)
}

/** Minutes between start and end, crossing midnight when needed. 0 when start === end. */
export function shiftDurationMinutes(starts: string, ends: string): number {
  const s = toMinutes(starts)
  const e = toMinutes(ends)
  if (Number.isNaN(s) || Number.isNaN(e) || s === e) return 0
  return e > s ? e - s : e + 1440 - s
}

/** Why these times cannot be a shift, or null when they can. */
export function validateShiftTimes(starts: string, ends: string, breakMinutes = 0): string | null {
  const s = toMinutes(starts)
  const e = toMinutes(ends)
  if (Number.isNaN(s) || Number.isNaN(e)) return 'Enter the start and end time as HH:MM.'
  if (s === e) return 'A shift cannot start and end at the same time.'
  const duration = shiftDurationMinutes(starts, ends)
  if (duration > MAX_SHIFT_MINUTES) return `A shift cannot be longer than ${MAX_SHIFT_MINUTES / 60} hours.`
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0) return 'Break must be a whole number of minutes, zero or more.'
  if (breakMinutes >= duration) return 'The break must be shorter than the shift.'
  return null
}

/** Whole days since 1970-01-01 for a `YYYY-MM-DD` date (UTC maths — no timezone involved). */
export function dayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

export function addDaysISO(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return t.toISOString().slice(0, 10)
}

/** ISO weekday of a date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const dow = new Date(dayIndex(date) * 86_400_000).getUTCDay() // 0 = Sunday
  return dow === 0 ? 7 : dow
}

/** The Monday on or before `date`. */
export function weekStartOf(date: string): string {
  return addDaysISO(date, -(isoWeekday(date) - 1))
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  return addDaysISO(date, 0) === date
}

/** Every date in [from, to], inclusive. */
export function datesInRange(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDaysISO(d, 1)) out.push(d)
  return out
}

/** Why [from, to] is not a usable range, or null. */
export function validateDateRange(from: string, to: string): string | null {
  if (!isValidDate(from) || !isValidDate(to)) return 'Enter valid dates.'
  if (to < from) return 'The end date cannot be before the start date.'
  if (dayIndex(to) - dayIndex(from) + 1 > MAX_RANGE_DAYS) return `Choose a range of ${MAX_RANGE_DAYS} days or fewer.`
  return null
}

/** Colour family for a shift with no template, from when it starts. */
export function inferShiftType(starts: string): ShiftCategory {
  const s = toMinutes(starts)
  if (s < 12 * 60) return 'morning'
  if (s < 18 * 60) return 'evening'
  return 'night'
}

/** '14:00' → '2:00 PM'. Lives in lib/format so every screen shares one formatter. */
export { formatTime12 } from '@/lib/format'

export type Interval = { start: number; end: number }

/** A shift as a [start, end) minute interval on the continuous timeline. */
export function shiftInterval(date: string, starts: string, ends: string): Interval {
  const base = dayIndex(date) * 1440
  const s = toMinutes(starts)
  return { start: base + s, end: base + s + shiftDurationMinutes(starts, ends) }
}

export function intervalsOverlap(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end
}

/** The slice of a stored shift the rules need. */
export type ShiftLike = {
  id?: string
  shiftDate: string
  kind: ShiftKind
  status: 'scheduled' | 'cancelled'
  starts: string | null
  ends: string | null
}

const live = (s: ShiftLike) => s.status === 'scheduled'

const MOVED_NOTE = 'Moved to '

/**
 * The note on the cancelled row left behind when a generated shift is moved to
 * another date. The row only stops generation recreating the shift there.
 */
export function movedPlaceholderNote(toDate: string): string {
  return `${MOVED_NOTE}${toDate}`
}

/** True for that guard row (a recurring-sourced cancelled shift carrying the marker note). */
export function isMovedPlaceholder(s: { status: string; source: string; note: string | null }): boolean {
  return s.status === 'cancelled' && s.source === 'recurring' && !!s.note?.startsWith(MOVED_NOTE)
}

function intervalOf(s: ShiftLike): Interval | null {
  if (s.kind !== 'work' || !s.starts || !s.ends) return null
  return shiftInterval(s.shiftDate, s.starts, s.ends)
}

/**
 * Ids of shifts that overlap another live shift of the SAME employee (an
 * overnight shift is compared against the next day's shifts too). Used for the
 * dashboard's conflict count and the red marker on cards.
 */
export function findOverlappingShiftIds(shifts: readonly (ShiftLike & { id: string; membershipId: string })[]): Set<string> {
  const byMember = new Map<string, { id: string; interval: Interval }[]>()
  for (const s of shifts) {
    if (!live(s)) continue
    const interval = intervalOf(s)
    if (!interval) continue
    const list = byMember.get(s.membershipId) ?? []
    list.push({ id: s.id, interval })
    byMember.set(s.membershipId, list)
  }
  const hit = new Set<string>()
  for (const list of byMember.values()) {
    list.sort((a, b) => a.interval.start - b.interval.start)
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length && list[j].interval.start < list[i].interval.end; j++) {
        hit.add(list[i].id)
        hit.add(list[j].id)
      }
    }
  }
  return hit
}

export type Candidate = {
  date: string
  kind: ShiftKind
  starts: string | null
  ends: string | null
  breakMinutes: number
}

export type MemberLike = { status: string; branchId: string | null }

/**
 * Everything wrong (or questionable) about placing `candidate` for one
 * employee, given that employee's existing shifts around the date.
 *
 * `existing` should hold the member's shifts from the day before the candidate
 * through the day after it, excluding the shift being edited.
 */
export function evaluateCandidate(
  candidate: Candidate,
  existing: readonly ShiftLike[],
  member: MemberLike,
  branchId: string,
): RosterIssue[] {
  const issues: RosterIssue[] = []
  if (member.status !== 'active') {
    issues.push({ code: 'member_inactive', severity: 'error', message: 'This employee is not active.' })
  }
  if (member.branchId && member.branchId !== branchId) {
    issues.push({ code: 'wrong_branch', severity: 'error', message: 'This employee belongs to another branch.' })
  }

  const sameDay = existing.filter((s) => live(s) && s.shiftDate === candidate.date)

  if (candidate.kind === 'weekly_off') {
    if (sameDay.some((s) => s.kind === 'weekly_off')) {
      issues.push({ code: 'duplicate', severity: 'error', message: 'This employee already has a weekly off on this day.' })
    }
    if (sameDay.some((s) => s.kind === 'work')) {
      issues.push({
        code: 'off_with_shifts',
        severity: 'warning',
        message: 'This employee already has a shift on this day.',
      })
    }
    return issues
  }

  const timeError = validateShiftTimes(candidate.starts ?? '', candidate.ends ?? '', candidate.breakMinutes)
  if (timeError) {
    issues.push({ code: 'invalid_times', severity: 'error', message: timeError })
    return issues
  }

  if (sameDay.some((s) => s.kind === 'work' && s.starts?.slice(0, 5) === candidate.starts && s.ends?.slice(0, 5) === candidate.ends)) {
    issues.push({ code: 'duplicate', severity: 'error', message: 'This employee already has this exact shift on this day.' })
  }
  if (sameDay.some((s) => s.kind === 'weekly_off')) {
    issues.push({ code: 'weekly_off_day', severity: 'warning', message: 'This day is marked as a weekly off for this employee.' })
  }

  const mine = shiftInterval(candidate.date, candidate.starts!, candidate.ends!)
  const clash = existing.some((s) => {
    if (!live(s)) return false
    const other = intervalOf(s)
    if (!other) return false
    // An identical shift is reported as a duplicate, not as an overlap too.
    if (s.shiftDate === candidate.date && s.starts?.slice(0, 5) === candidate.starts && s.ends?.slice(0, 5) === candidate.ends) return false
    return intervalsOverlap(mine, other)
  })
  if (clash) {
    issues.push({ code: 'overlap', severity: 'warning', message: 'This overlaps another shift for the same employee.' })
  }
  return issues
}

export const hasError = (issues: readonly RosterIssue[]) => issues.some((i) => i.severity === 'error')
export const warningsOf = (issues: readonly RosterIssue[]) => issues.filter((i) => i.severity === 'warning')

/** Do two weekly patterns' date ranges intersect? `null` end means open-ended. */
export function dateRangesIntersect(
  a: { from: string; to: string | null },
  b: { from: string; to: string | null },
): boolean {
  return a.from <= (b.to ?? '9999-12-31') && b.from <= (a.to ?? '9999-12-31')
}
