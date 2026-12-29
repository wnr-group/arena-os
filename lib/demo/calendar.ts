import { addDays } from '@/lib/booking/time'

/** Pure calendar arithmetic on plain `YYYY-MM-DD` dates (no timezone involved). */

export type CalendarView = 'month' | 'week' | 'day'
export const VIEWS: CalendarView[] = ['month', 'week', 'day']

/** 0 = Sunday .. 6 = Saturday */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export const startOfWeek = (date: string) => addDays(date, -weekdayOf(date))
export const startOfMonth = (date: string) => `${date.slice(0, 7)}-01`

export function addMonths(date: string, delta: number): string {
  const [y, m] = date.split('-').map(Number)
  const t = y * 12 + (m - 1) + delta
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`
}

/** The first date shown and the (exclusive) end date for a view anchored on `date`. */
export function rangeFor(view: CalendarView, date: string): { from: string; to: string } {
  if (view === 'day') return { from: date, to: addDays(date, 1) }
  if (view === 'week') {
    const from = startOfWeek(date)
    return { from, to: addDays(from, 7) }
  }
  const from = startOfWeek(startOfMonth(date))
  return { from, to: addDays(from, 42) }
}

/** Where "previous" / "next" go from `date` in each view. */
export function step(view: CalendarView, date: string, dir: -1 | 1): string {
  if (view === 'day') return addDays(date, dir)
  if (view === 'week') return addDays(date, 7 * dir)
  return addMonths(date, dir)
}

export function title(view: CalendarView, date: string): string {
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => {
    const [y, m, dd] = d.split('-').map(Number)
    return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...o }).format(new Date(Date.UTC(y, m - 1, dd, 12)))
  }
  if (view === 'month') return fmt(date, { month: 'long', year: 'numeric' })
  if (view === 'day') return fmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const from = startOfWeek(date)
  const to = addDays(from, 6)
  return `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

export function dayLabel(date: string, o: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...o }).format(new Date(Date.UTC(y, m - 1, d, 12)))
}

/**
 * Side-by-side lanes for events that overlap in time, so two reps' demos at the
 * same moment sit next to each other instead of on top of each other.
 */
export function layoutLanes<T extends { startMin: number; endMin: number }>(events: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...events].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
  const out: (T & { lane: number; lanes: number })[] = []
  let cluster: (T & { lane: number; lanes: number })[] = []
  let clusterEnd = -1
  const laneEnds: number[] = []

  const flush = () => {
    for (const e of cluster) e.lanes = laneEnds.length
    out.push(...cluster)
    cluster = []
    laneEnds.length = 0
  }

  for (const e of sorted) {
    if (cluster.length > 0 && e.startMin >= clusterEnd) flush()
    let lane = laneEnds.findIndex((end) => end <= e.startMin)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(e.endMin)
    } else laneEnds[lane] = e.endMin
    cluster.push({ ...e, lane, lanes: 1 })
    clusterEnd = Math.max(clusterEnd, e.endMin)
  }
  flush()
  return out
}
