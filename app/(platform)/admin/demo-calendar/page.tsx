import Link from 'next/link'
import { CalendarX, ChevronLeft, ChevronRight, Settings2 } from 'lucide-react'
import { getCurrentUser } from '@/lib/auth/session'
import { cn } from '@/lib/utils/cn'
import { EmptyState, PageHeader, SectionCard } from '@/components/platform/ui/primitives'
import { STATUS_STYLE, fmtTime, venueText } from '@/components/platform/demo/shared'
import { STATUS_LABEL, type DemoStatus } from '@/lib/demo/constants'
import { VIEWS, dayLabel, layoutLanes, rangeFor, startOfMonth, step, title, type CalendarView } from '@/lib/demo/calendar'
import { calendarEvents, loadSettings } from '@/lib/demo/service'
import { requirePlatformAdmin } from '@/lib/platform/guard'
import { addDays, todayInZone } from '@/lib/booking/time'

type Event = Awaited<ReturnType<typeof calendarEvents>>['events'][number]

/** Left border + soft fill per status, so the state reads at a glance. */
const EVENT_STYLE: Record<DemoStatus, string> = {
  pending: 'border-l-warning bg-warning-bg text-foreground',
  confirmed: 'border-l-success bg-success-bg text-foreground',
  rescheduled: 'border-l-primary bg-accent text-foreground',
  completed: 'border-l-neutral bg-neutral-bg text-muted-foreground',
  cancelled: 'border-l-destructive bg-destructive/10 text-muted-foreground',
  no_show: 'border-l-destructive bg-destructive/10 text-foreground',
}

const HOUR_PX = 56

export default async function DemoCalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null
  await requirePlatformAdmin()

  const sp = await searchParams
  const settings = await loadSettings()
  const tz = settings.timezone
  const today = todayInZone(tz)
  const view: CalendarView = (VIEWS as string[]).includes(sp.view ?? '') ? (sp.view as CalendarView) : 'week'
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today
  const { from, to } = rangeFor(view, date)
  const { events } = await calendarEvents(from, to)

  const href = (v: CalendarView, d: string) => `/admin/demo-calendar?view=${v}&date=${d}`
  const localDate = (e: Event) => todayInZone(tz, e.start)
  const byDate = new Map<string, Event[]>()
  for (const e of events) byDate.set(localDate(e), [...(byDate.get(localDate(e)) ?? []), e])

  return (
    <div>
      <PageHeader
        title="Demo calendar"
        description={`Confirmed and past demos, in ${tz === 'Asia/Kolkata' ? 'IST' : tz}. Cancelled demos are not shown. Click a demo to open it.`}
        actions={
          <Link href="/admin/demo-availability" className="inline-flex items-center gap-2 rounded-lg border bg-card px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted">
            <Settings2 size={15} aria-hidden /> Availability
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={href(view, step(view, date, -1))} aria-label="Previous" className="rounded-lg border bg-card p-2 transition-colors hover:bg-muted">
            <ChevronLeft size={16} aria-hidden />
          </Link>
          <Link href={href(view, today)} className="rounded-lg border bg-card px-3 py-1.5 text-sm font-semibold transition-colors hover:bg-muted">
            Today
          </Link>
          <Link href={href(view, step(view, date, 1))} aria-label="Next" className="rounded-lg border bg-card p-2 transition-colors hover:bg-muted">
            <ChevronRight size={16} aria-hidden />
          </Link>
          <h2 className="ml-2 text-base font-bold sm:text-lg">{title(view, date)}</h2>
        </div>

        <div role="tablist" aria-label="Calendar view" className="inline-flex rounded-lg border bg-card p-0.5">
          {VIEWS.map((v) => (
            <Link
              key={v}
              role="tab"
              aria-selected={v === view}
              href={href(v, date)}
              className={cn('rounded-md px-3 py-1.5 text-sm font-semibold capitalize transition-colors', v === view ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {v}
            </Link>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {(['confirmed', 'rescheduled', 'completed', 'no_show'] as DemoStatus[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={cn('size-2.5 rounded-sm', STATUS_STYLE[s].split(' ')[0])} aria-hidden /> {STATUS_LABEL[s]}
          </span>
        ))}
      </div>

      <SectionCard>
        {view === 'month' ? (
          <MonthGrid date={date} from={from} today={today} byDate={byDate} tz={tz} href={href} />
        ) : (
          <TimeGrid
            days={Array.from({ length: view === 'day' ? 1 : 7 }, (_, i) => addDays(from, i))}
            today={today}
            byDate={byDate}
            tz={tz}
            workStart={settings.workStart}
            workEnd={settings.workEnd}
            href={href}
            single={view === 'day'}
          />
        )}
      </SectionCard>

      {events.length === 0 && (
        <div className="mt-4">
          <SectionCard>
            <EmptyState icon={CalendarX} title="No demos in this period" description="Confirm a pending request to put a demo on the calendar." action={<Link href="/admin/demo-bookings?status=pending" className="rounded-lg border px-3.5 py-2 text-sm font-semibold hover:bg-muted">View pending requests</Link>} />
          </SectionCard>
        </div>
      )}
    </div>
  )
}

function eventLabel(e: Event, tz: string) {
  return `${fmtTime(e.start, tz)} · ${e.fullName}`
}

function eventTitle(e: Event, tz: string) {
  return [
    `${e.fullName} (${e.reference})`,
    `${fmtTime(e.start, tz)} – ${fmtTime(e.end, tz)}`,
    e.businessName,
    venueText(e.survey),
    e.representativeName ? `With ${e.representativeName}` : null,
    STATUS_LABEL[e.status as DemoStatus],
  ]
    .filter(Boolean)
    .join('\n')
}

function MonthGrid({ date, from, today, byDate, tz, href }: { date: string; from: string; today: string; byDate: Map<string, Event[]>; tz: string; href: (v: CalendarView, d: string) => string }) {
  const month = startOfMonth(date).slice(0, 7)
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i))
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[44rem]">
        <div className="grid grid-cols-7 border-b bg-muted/60 text-center text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <div key={d} className="py-2">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const list = byDate.get(d) ?? []
            const inMonth = d.startsWith(month)
            return (
              <div key={d} className={cn('min-h-28 border-b border-r p-1.5 [&:nth-child(7n)]:border-r-0', !inMonth && 'bg-muted/40')}>
                <Link
                  href={href('day', d)}
                  className={cn('inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold', d === today ? 'bg-primary text-primary-foreground' : inMonth ? 'hover:bg-muted' : 'text-subtle-foreground hover:bg-muted')}
                >
                  {Number(d.slice(8))}
                </Link>
                <ul className="mt-1 space-y-1">
                  {list.slice(0, 3).map((e) => (
                    <li key={e.id}>
                      <Link href={`/admin/demo-bookings/${e.id}`} title={eventTitle(e, tz)} className={cn('block truncate rounded border-l-[3px] px-1.5 py-0.5 text-[0.7rem] font-medium', EVENT_STYLE[e.status as DemoStatus])}>
                        {eventLabel(e, tz)}
                      </Link>
                    </li>
                  ))}
                  {list.length > 3 && (
                    <li>
                      <Link href={href('day', d)} className="px-1.5 text-[0.7rem] font-semibold text-primary hover:underline">
                        +{list.length - 3} more
                      </Link>
                    </li>
                  )}
                </ul>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function minutesOfDay(e: Date, tz: string): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(e).split(':').map(Number)
  return (h % 24) * 60 + m
}

function TimeGrid({ days, today, byDate, tz, workStart, workEnd, href, single }: { days: string[]; today: string; byDate: Map<string, Event[]>; tz: string; workStart: string; workEnd: string; href: (v: CalendarView, d: string) => string; single: boolean }) {
  // Show the working day, widened to fit any demo that falls outside it.
  const all = days.flatMap((d) => byDate.get(d) ?? [])
  const startHour = Math.min(Number(workStart.slice(0, 2)), ...all.map((e) => Math.floor(minutesOfDay(e.start, tz) / 60)))
  const endHour = Math.max(Math.ceil((Number(workEnd.slice(0, 2)) * 60 + Number(workEnd.slice(3, 5))) / 60), ...all.map((e) => Math.ceil(minutesOfDay(e.end, tz) / 60)))
  const hours = Array.from({ length: Math.max(1, endHour - startHour) }, (_, i) => startHour + i)
  const ppm = HOUR_PX / 60

  return (
    <div className="overflow-x-auto">
      <div className={single ? 'min-w-[22rem]' : 'min-w-[52rem]'}>
        <div className="grid border-b bg-muted/60" style={{ gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => (
            <Link key={d} href={href('day', d)} className="border-l py-2 text-center hover:bg-muted">
              <span className="block text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">{dayLabel(d, { weekday: 'short' })}</span>
              <span className={cn('mx-auto mt-0.5 inline-flex size-7 items-center justify-center rounded-full text-sm font-bold', d === today && 'bg-primary text-primary-foreground')}>{Number(d.slice(8))}</span>
            </Link>
          ))}
        </div>

        <div className="grid" style={{ gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }}>
          <div>
            {hours.map((h) => (
              <div key={h} style={{ height: HOUR_PX }} className="pr-2 pt-0.5 text-right text-[0.7rem] tabular-nums text-muted-foreground">
                {`${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const placed = layoutLanes(
              (byDate.get(d) ?? []).map((e) => ({ e, startMin: minutesOfDay(e.start, tz), endMin: minutesOfDay(e.end, tz) })),
            )
            return (
              <div key={d} className="relative border-l" style={{ height: hours.length * HOUR_PX }}>
                {hours.map((h, i) => (
                  <div key={h} className="absolute inset-x-0 border-t" style={{ top: i * HOUR_PX }} aria-hidden />
                ))}
                {placed.map(({ e, startMin, endMin, lane, lanes }) => (
                  <Link
                    key={e.id}
                    href={`/admin/demo-bookings/${e.id}`}
                    title={eventTitle(e, tz)}
                    className={cn('absolute overflow-hidden rounded border-l-[3px] px-1.5 py-0.5 text-[0.7rem] leading-tight shadow-sm transition hover:z-10 hover:shadow-md', EVENT_STYLE[e.status as DemoStatus])}
                    style={{
                      top: (startMin - startHour * 60) * ppm,
                      height: Math.max((endMin - startMin) * ppm, 26),
                      left: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                    }}
                  >
                    <span className="block truncate font-semibold">{e.fullName}</span>
                    <span className="block truncate text-muted-foreground">
                      {fmtTime(e.start, tz)}
                      {e.representativeName ? ` · ${e.representativeName}` : ''}
                    </span>
                    {e.businessName && <span className="block truncate text-muted-foreground">{e.businessName}</span>}
                  </Link>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
