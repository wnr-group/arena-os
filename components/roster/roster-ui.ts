import type { BoardShift } from '@/lib/roster/data'
import { formatTime12, shiftDurationMinutes } from '@/lib/roster/rules'

export const fieldInput =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm shadow-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/30 disabled:opacity-60'
export const fieldLabel = 'mb-1 block text-xs font-medium text-muted-foreground'
export const errorBox = 'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive'
export const okBox = 'rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800'

/** Soft, low-saturation fills per shift family. Weekly off is neutral; cancelled is muted. */
export const CATEGORY_STYLE = {
  morning: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800',
  evening: 'border-sky-500/30 bg-sky-500/10 text-sky-800',
  night: 'border-rose-500/30 bg-rose-500/10 text-rose-800',
} as const
export const OFF_STYLE = 'border-border bg-muted text-muted-foreground'
export const CANCELLED_STYLE = 'border-dashed border-border bg-muted/40 text-muted-foreground'
export const CATEGORY_LABEL = { morning: 'Morning', evening: 'Evening', night: 'Night' } as const

export function shiftStyle(s: Pick<BoardShift, 'kind' | 'status' | 'type'>): string {
  if (s.status === 'cancelled') return CANCELLED_STYLE
  if (s.kind === 'weekly_off') return OFF_STYLE
  return CATEGORY_STYLE[s.type ?? 'morning']
}

export function timeRange(s: Pick<BoardShift, 'starts' | 'ends'>): string {
  if (!s.starts || !s.ends) return ''
  return `${formatTime12(s.starts)} – ${formatTime12(s.ends)}`
}

export function breakLabel(minutes: number): string {
  return minutes > 0 ? `${minutes} min break` : ''
}

export function durationLabel(starts: string, ends: string): string {
  const m = shiftDurationMinutes(starts, ends)
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`
}

export const WEEKDAYS = [
  { n: 1, short: 'Mon', long: 'Monday' },
  { n: 2, short: 'Tue', long: 'Tuesday' },
  { n: 3, short: 'Wed', long: 'Wednesday' },
  { n: 4, short: 'Thu', long: 'Thursday' },
  { n: 5, short: 'Fri', long: 'Friday' },
  { n: 6, short: 'Sat', long: 'Saturday' },
  { n: 7, short: 'Sun', long: 'Sunday' },
] as const

/** 'YYYY-MM-DD' → { weekday: 'Mon', day: '12', month: 'Mar' } without any timezone maths. */
export function dateParts(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  return {
    weekday: t.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    day: String(d),
    month: t.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
    year: String(y),
  }
}

export function rangeLabel(from: string, to: string): string {
  const a = dateParts(from)
  const b = dateParts(to)
  if (from === to) return `${a.month} ${a.day}, ${a.year}`
  return a.year === b.year ? `${a.month} ${a.day} – ${b.month} ${b.day}, ${b.year}` : `${a.month} ${a.day}, ${a.year} – ${b.month} ${b.day}, ${b.year}`
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
