import { addDays, todayInZone, weekdayInZone, zonedTimeToUtc } from '@/lib/booking/time'

/**
 * Pure scheduling rules for demo calls — no DB, no server-only — so they are
 * unit-testable and the server action can re-run exactly the rules the picker
 * showed. The picker is a convenience; this is the authority.
 */

export type DemoSettings = {
  timezone: string
  /** 0 = Sunday .. 6 = Saturday */
  workingDays: number[]
  /** 'HH:mm' */
  workStart: string
  workEnd: string
  durationMinutes: number
  bufferMinutes: number
  minNoticeHours: number
  maxAdvanceDays: number
}

export type RepHours = { dayOfWeek: number; start: string; end: string }
export type BlockedRange = { start: string; end: string }
/** An existing active appointment: it holds [start, holdEnd). */
export type BusyRange = { start: Date; holdEnd: Date }

export type Slot = { start: Date; end: Date; holdEnd: Date; time: string }

export type SlotContext = {
  now: Date
  /** 'YYYY-MM-DD' dates nobody takes demos on. */
  blockedDates: Set<string>
  /** Blocked ranges for the date being asked about. */
  blockedSlots: BlockedRange[]
  /** null → follow the global hours; [] or rows → those rows are the only hours. */
  repHours: RepHours[] | null
  busy: BusyRange[]
}

const MIN = 60_000

export const hhmm = (t: string) => t.slice(0, 5)

function minutesOf(t: string): number {
  const [h, m] = hhmm(t).split(':').map(Number)
  return h * 60 + m
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd

/** The windows [startMin, endMin) a representative takes demos in on this weekday. */
function workWindows(settings: DemoSettings, weekday: number, repHours: RepHours[] | null): [number, number][] {
  if (repHours && repHours.length > 0) {
    return repHours.filter((r) => r.dayOfWeek === weekday).map((r) => [minutesOf(r.start), minutesOf(r.end)])
  }
  if (!settings.workingDays.includes(weekday)) return []
  return [[minutesOf(settings.workStart), minutesOf(settings.workEnd)]]
}

/**
 * Every bookable start time on `date` (YYYY-MM-DD in the settings' timezone).
 *
 * Slots sit on a grid of (duration + buffer) from the start of each working
 * window, so back-to-back demos always leave the buffer. A slot is dropped when
 * it is outside the hours, on a blocked date / blocked range, closer than the
 * minimum notice, beyond the booking horizon, or overlaps another active demo.
 */
export function slotsForDate(date: string, settings: DemoSettings, ctx: SlotContext): Slot[] {
  const { timezone: tz } = settings
  const today = todayInZone(tz, ctx.now)
  if (date < today || date > addDays(today, settings.maxAdvanceDays)) return []
  if (ctx.blockedDates.has(date)) return []

  const weekday = weekdayInZone(date, tz)
  const windows = workWindows(settings, weekday, ctx.repHours)
  const earliest = ctx.now.getTime() + settings.minNoticeHours * 60 * MIN
  const duration = settings.durationMinutes
  const step = duration + settings.bufferMinutes

  const out: Slot[] = []
  for (const [from, to] of windows) {
    for (let m = from; m + duration <= to; m += step) {
      const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
      const start = zonedTimeToUtc(date, time, tz)
      if (start.getTime() < earliest) continue

      const end = new Date(start.getTime() + duration * MIN)
      const holdEnd = new Date(end.getTime() + settings.bufferMinutes * MIN)

      if (ctx.blockedSlots.some((b) => overlaps(m, m + duration, minutesOf(b.start), minutesOf(b.end)))) continue
      if (ctx.busy.some((b) => overlaps(start.getTime(), holdEnd.getTime(), b.start.getTime(), b.holdEnd.getTime()))) continue

      out.push({ start, end, holdEnd, time })
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime())
}

/** The slot starting exactly at `start`, or null when the rules above do not allow it. */
export function findSlot(date: string, time: string, settings: DemoSettings, ctx: SlotContext): Slot | null {
  return slotsForDate(date, settings, ctx).find((s) => s.time === hhmm(time)) ?? null
}
