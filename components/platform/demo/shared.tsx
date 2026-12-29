import { cn } from '@/lib/utils/cn'
import {
  STATUS_LABEL,
  automateLabel,
  problemLabel,
  systemLabel,
  venueLabel,
  type DemoStatus,
} from '@/lib/demo/constants'
import type { DemoSurvey } from '@/db/schema'

/** Colour per status. Pending reads as "needs action"; confirmed / rescheduled as "booked"; the rest as closed. */
export const STATUS_STYLE: Record<DemoStatus, string> = {
  pending: 'bg-warning-bg text-warning',
  confirmed: 'bg-success-bg text-success',
  rescheduled: 'bg-accent text-accent-foreground',
  completed: 'bg-neutral-bg text-neutral',
  cancelled: 'bg-destructive/10 text-destructive',
  no_show: 'bg-destructive/10 text-destructive',
}

export function DemoStatusBadge({ status }: { status: string }) {
  const s = status as DemoStatus
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[s] ?? 'bg-neutral-bg text-neutral')}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {STATUS_LABEL[s] ?? status}
    </span>
  )
}

export function fmtDate(d: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(new Date(d))
}
export function fmtTime(d: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(new Date(d))
}
export function fmtDateTime(d: Date | string, timeZone: string): string {
  return `${fmtDate(d, timeZone)}, ${fmtTime(d, timeZone)}`
}

/** Venue type(s), as one string, for tables. */
export const venueText = (s: DemoSurvey | null) => (s?.venueTypes?.length ? s.venueTypes.map(venueLabel).join(', ') : null)

/** The survey as label / value pairs; an unanswered question shows as "Not answered" so a skipped survey is visible as such. */
export function surveyRows(s: DemoSurvey | null): [string, string | null][] {
  return [
    ['Venue type', venueText(s)],
    ['Biggest operational problem', problemLabel(s?.problem)],
    ['Current system', systemLabel(s?.currentSystem)],
    ['Wants to automate first', automateLabel(s?.automateFirst)],
    ['Tables / stations / goals', s?.scale ?? null],
  ]
}

export function SurveyList({ survey }: { survey: DemoSurvey | null }) {
  return (
    <dl className="space-y-3 text-sm">
      {surveyRows(survey).map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
          <dd className={cn('mt-0.5 whitespace-pre-wrap', v ? 'font-medium' : 'text-subtle-foreground')}>{v ?? 'Not answered'}</dd>
        </div>
      ))}
    </dl>
  )
}
