import Link from 'next/link'
import { Fragment, Suspense } from 'react'
import { Activity, AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock, Gauge, IndianRupee, PieChart, Radio, TrendingUp, Trophy, UserCheck } from 'lucide-react'
import type { ActiveContext } from '@/lib/tenant/context'
import {
  getMoneyData,
  getOperationalOverview,
  PERIODS,
  type CurrentMoney,
  type LiveRow,
  type MoneyData,
  type OperationalOverview,
  type Period,
} from '@/lib/dashboard/overview'
import { kpiCardCount, type OverviewPlan, type OverviewWidgetKey } from '@/lib/dashboard/widgets'
import { formatMoney, timeInZone } from '@/lib/format'
import { Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/lib/utils/cn'
import { TrendChart } from './TrendChart'
import { HourColumns, RankedBars, SourceDonut, Sparkline } from './charts'

type Delta = { text: string; up: boolean } | null

/** Percentage change; null when there is nothing to compare against (so no fake "+∞%"). */
function pctDelta(now: number, before: number): Delta {
  if (before <= 0) return null
  const pct = Math.round(((now - before) / before) * 100)
  return { text: `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%`, up: pct >= 0 }
}

/** Percentage-point change for a figure that is already a percentage. */
function ptsDelta(now: number | null, before: number | null): Delta {
  if (now === null || before === null) return null
  const pts = Math.round((now - before) * 10) / 10
  if (pts === 0) return { text: '● no change', up: true }
  return { text: `${pts > 0 ? '▲' : '▼'} ${Math.abs(pts)} pts`, up: pts > 0 }
}

const PERIOD_LABEL: Record<Period, string> = { 7: 'last 7 days', 30: 'last 30 days', 90: 'last 90 days' }

export function PeriodTabs({ period }: { period: Period }) {
  return (
    <nav aria-label="Time range" className="inline-flex rounded-xl border border-border bg-card p-1 text-sm font-semibold shadow-sm">
      {PERIODS.map((p) => (
        <Link
          key={p}
          href={p === 7 ? '/dashboard' : `/dashboard?range=${p}`}
          scroll={false}
          aria-current={p === period ? 'page' : undefined}
          className={cn(
            'rounded-lg px-3.5 py-1.5 transition',
            p === period ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {p}D
        </Link>
      ))}
    </nav>
  )
}

/** Grid columns for a row of `n` key-figure cards: the strip fills its row whatever the plan shows. */
const KPI_GRID: Record<number, string> = {
  1: '',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-2 lg:grid-cols-3',
  4: 'sm:grid-cols-2 lg:grid-cols-4',
}

function KpiSkeleton({ n }: { n: number }) {
  return (
    <div className={cn('mt-6 grid gap-4', KPI_GRID[n] ?? KPI_GRID[4])} aria-busy="true">
      {Array.from({ length: n }, (_, i) => (
        <Skeleton key={i} className="h-[132px] rounded-2xl" />
      ))}
    </div>
  )
}

function PanelSkeleton() {
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-3" aria-busy="true">
      <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
      <Skeleton className="h-80 rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl lg:col-span-2" />
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  )
}

/**
 * Everything the Overview adds above the quick links: one load, one streamed
 * block. `plan` (lib/dashboard/plan.ts) says which widgets render and what data
 * they need; nothing else is queried.
 */
export function OverviewWidgets({ ctx, enabledModules, period, plan }: { ctx: ActiveContext; enabledModules: string[]; period: Period; plan: OverviewPlan }) {
  const n = kpiCardCount(plan)
  return (
    <Suspense
      key={period}
      fallback={
        <>
          {n > 0 && <KpiSkeleton n={n} />}
          {plan.rows.length > 0 && <PanelSkeleton />}
        </>
      }
    >
      <Content ctx={ctx} enabledModules={enabledModules} period={period} plan={plan} />
    </Suspense>
  )
}

function Kpi({
  icon, label, value, delta, hint, spark, tint = 'primary',
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  delta?: Delta
  hint?: string
  spark?: number[]
  tint?: 'primary' | 'mint' | 'amber'
}) {
  const tone = { primary: 'bg-accent text-primary', mint: 'bg-mint-bg text-mint', amber: 'bg-amber-bg text-amber' }[tint]
  return (
    <div className="panel-lift relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-medium text-muted-foreground">{label}</p>
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', tone)}>{icon}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="min-w-0 text-[1.75rem] font-bold leading-none tracking-tight tabular-nums">{value}</p>
        {delta && (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
              delta.up ? 'bg-mint-bg text-mint' : 'bg-amber-bg text-amber',
            )}
          >
            {delta.text}
          </span>
        )}
      </div>
      {hint && <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      {spark && (
        <div className="mt-auto pt-4">
          <Sparkline values={spark} className="h-12 w-full" />
        </div>
      )}
    </div>
  )
}

/** What every widget renderer may read. */
type Ctx = {
  ctx: ActiveContext
  period: Period
  money: MoneyData | null
  ops: OperationalOverview
  /** Money to the paise, and headline figures without them so they never truncate next to a sparkline. */
  fmt: { money: (n: number) => string; money0: (n: number) => string }
  tz: string
  /** "vs previous 7 days" */
  vs: string
}

const EMPTY_OPS: OperationalOverview = {
  bookingsToday: 0,
  liveCount: 0,
  upcomingCount: 0,
  live: [],
  upcoming: [],
  attention: [],
  staff: null,
}

/** Widget key → how it draws. Exhaustive over the catalogue: a new widget does not compile until it has one. */
const RENDER: Record<OverviewWidgetKey, (r: Ctx, className?: string) => React.ReactNode> = {
  'dashboard.kpi_revenue': (r) => {
    const cur = r.money?.current
    if (!cur) return null
    const prev = r.money?.previous
    return (
      <Kpi
        key="revenue"
        icon={<IndianRupee size={18} aria-hidden />}
        label={`Revenue · ${PERIOD_LABEL[r.period]}`}
        value={r.fmt.money0(cur.total)}
        delta={prev ? pctDelta(cur.total, prev.prevTotal) : null}
        hint={`${r.vs} · today ${r.fmt.money(cur.today)}`}
        spark={cur.days.slice(-12).map((d) => d.net)}
      />
    )
  },
  'dashboard.kpi_bookings': (r) => {
    const cur = r.money?.current
    if (!cur) return null
    const prev = r.money?.previous
    return (
      <Kpi
        key="bookings"
        icon={<CalendarDays size={18} aria-hidden />}
        label="Bookings"
        value={String(cur.bookings)}
        delta={prev ? pctDelta(cur.bookings, prev.prevBookings) : null}
        hint={`${r.vs} · ${r.ops.liveCount} live now`}
        spark={cur.days.slice(-12).map((d) => d.bookings)}
      />
    )
  },
  'dashboard.kpi_occupancy': (r) => {
    const cur = r.money?.current
    if (!cur) return null
    const prev = r.money?.previous
    return (
      <Kpi
        key="occupancy"
        icon={<Gauge size={18} aria-hidden />}
        label="Occupancy"
        value={cur.occupancyPercent === null ? '—' : `${cur.occupancyPercent}%`}
        delta={prev ? ptsDelta(cur.occupancyPercent, prev.prevOccupancyPercent) : null}
        hint={cur.occupancyPercent === null ? 'No bookable hours in this period' : r.vs}
        tint="mint"
      />
    )
  },
  'dashboard.kpi_net': (r) => {
    const m = r.money?.month
    if (!m) return null
    return (
      <Kpi
        key="net"
        icon={<TrendingUp size={18} aria-hidden />}
        label="Net this month"
        value={r.fmt.money0(m.net)}
        hint={`${r.fmt.money(m.revenue)} in + ${r.fmt.money(m.otherIncome)} other − ${r.fmt.money(m.expenses)} expenses, after payroll`}
        tint={m.net >= 0 ? 'mint' : 'amber'}
      />
    )
  },
  // The operational strip: three cards, drawn only when the revenue cards are not.
  'dashboard.kpi_today': (r) => (
    <>
      <Kpi icon={<CalendarDays size={18} aria-hidden />} label="Bookings today" value={String(r.ops.bookingsToday)} hint={`${r.ops.upcomingCount} starting in the next 2 hours`} />
      <Kpi icon={<Radio size={18} aria-hidden />} label="Live now" value={String(r.ops.liveCount)} hint="Sessions and tables in use" tint="mint" />
      <Kpi
        icon={<AlertTriangle size={18} aria-hidden />}
        label="Needs attention"
        value={String(r.ops.attention.reduce((a, i) => a + i.count, 0))}
        hint="Items waiting on someone"
        tint="amber"
      />
    </>
  ),
  'dashboard.trend': (r, className) => {
    const cur = r.money?.current
    if (!cur) return null
    return (
      <Card title={`Revenue trend · ${PERIOD_LABEL[r.period]}`} icon={<Activity size={15} aria-hidden />} className={className}>
        <TrendChart days={cur.days} prevDays={r.money?.previous?.prevDays ?? []} currency={r.ctx.tenant.currency} />
      </Card>
    )
  },
  'dashboard.attention': (r) => <Attention items={r.ops.attention} />,
  'dashboard.team_today': (r) =>
    r.ops.staff && (
      <Card title="Team today" icon={<UserCheck size={15} aria-hidden />}>
        <p className="text-2xl font-bold tabular-nums">{r.ops.staff.onShiftNow}</p>
        <p className="text-xs text-muted-foreground">on shift now · {r.ops.staff.clockedInToday} clocked in today</p>
        <Link href="/dashboard/attendance" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          Open attendance <ArrowRight size={12} aria-hidden />
        </Link>
      </Card>
    ),
  'dashboard.right_now': (r, className) => <RightNow live={r.ops.live} upcoming={r.ops.upcoming} tz={r.tz} className={className} />,
  'dashboard.revenue_split': (r) => (r.money?.current ? <Split cur={r.money.current} money={r.fmt.money} /> : null),
  'dashboard.peak_hours': (r, className) =>
    r.money?.current && (
      <Card title="Peak hours" icon={<Clock size={15} aria-hidden />} className={className}>
        <HourColumns hours={r.money.current.peakHours} />
      </Card>
    ),
  'dashboard.top_resources': (r) =>
    r.money?.current && (
      <Card title="Most used resources" icon={<Trophy size={15} aria-hidden />}>
        <RankedBars
          rows={r.money.current.topResources.map((x) => ({ label: x.name, sub: x.type, value: x.hours, display: String(x.hours) }))}
          unit="hrs"
        />
      </Card>
    ),
}

const render = (key: string, r: Ctx, className?: string) => RENDER[key as OverviewWidgetKey](r, className)

async function Content({ ctx, enabledModules, period, plan }: { ctx: ActiveContext; enabledModules: string[]; period: Period; plan: OverviewPlan }) {
  const has = (need: string) => (plan.needs as ReadonlySet<string>).has(need)
  const wantsOps = has('ops.counts') || has('ops.live') || has('ops.upcoming') || has('ops.attention') || has('ops.staff')
  // Only what the visible widgets need is queried; a part nobody asked for is never loaded.
  const [money, ops] = await Promise.all([
    getMoneyData(ctx, period, { current: has('money.current'), previous: has('money.previous'), month: has('money.month') }),
    wantsOps
      ? getOperationalOverview(ctx, enabledModules, {
          counts: has('ops.counts'),
          live: has('ops.live'),
          upcoming: has('ops.upcoming'),
          attention: has('ops.attention'),
          staff: has('ops.staff'),
        })
      : Promise.resolve(EMPTY_OPS),
  ])
  const r: Ctx = {
    ctx,
    period,
    money,
    ops,
    fmt: {
      money: (n) => formatMoney(n, ctx.tenant.currency),
      money0: (n) =>
        new Intl.NumberFormat('en-IN', { style: 'currency', currency: ctx.tenant.currency, maximumFractionDigits: 0 }).format(n),
    },
    tz: ctx.tenant.timezone,
    vs: `vs previous ${period} days`,
  }

  const kpiCount = kpiCardCount(plan)
  return (
    <>
      {kpiCount > 0 && (
        <section aria-label="Key figures" className={cn('mt-6 grid gap-4', KPI_GRID[kpiCount] ?? KPI_GRID[4])}>
          {plan.kpis.keys.map((k) => (
            <Fragment key={k}>{render(k, r)}</Fragment>
          ))}
        </section>
      )}

      {plan.rows.length > 0 && (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {plan.rows.flatMap((row) =>
            row.cells.map((cell, i) => {
              // A lone cell takes the whole row; beside another, a wide one takes two thirds.
              const sole = row.cells.length === 1
              const span = sole ? 'lg:col-span-3' : cell.width === 'wide' ? 'lg:col-span-2' : undefined
              if (cell.stack) {
                return (
                  <div key={`${row.id}-${i}`} className={cn('flex min-w-0 flex-col gap-4', sole && 'lg:col-span-3 lg:grid lg:grid-cols-2')}>
                    {cell.widgets.map((k) => (
                      <Fragment key={k}>{render(k, r)}</Fragment>
                    ))}
                  </div>
                )
              }
              return cell.widgets.map((k) => <Fragment key={k}>{render(k, r, span)}</Fragment>)
            }),
          )}
        </div>
      )}
    </>
  )
}

function Split({ cur, money }: { cur: CurrentMoney; money: (n: number) => string }) {
  const slices = [
    { label: 'Bookings', value: cur.split.booking, color: 'var(--chart-1)' },
    { label: 'Food & drinks', value: cur.split.food, color: 'var(--chart-2)' },
    { label: 'Memberships', value: cur.split.membership, color: 'var(--chart-3)' },
    { label: 'Service charge', value: cur.split.serviceCharge, color: 'var(--chart-4)' },
  ]
  const total = slices.reduce((a, s) => a + s.value, 0)
  return (
    <Card title="Revenue by source" icon={<PieChart size={15} aria-hidden />}>
      {total === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No payments in this period yet.</p>
      ) : (
        <SourceDonut slices={slices} total={total} format={money} />
      )}
    </Card>
  )
}

function Card({ title, icon, children, className }: { title: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm', className)}>
      <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight">
        {icon && <span className="text-primary">{icon}</span>}
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function SessionList({ rows, tz, empty, endLabel, flagOverdue }: { rows: LiveRow[]; tz: string; empty: string; endLabel: string; flagOverdue?: boolean }) {
  if (rows.length === 0) return <p className="py-3 text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href="/dashboard/bookings" className="flex items-center gap-3 py-2.5 text-sm hover:text-primary">
            <span className="w-[4.5rem] shrink-0 font-semibold tabular-nums">{timeInZone(r.at, tz)}</span>
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{r.resource ?? 'Booking'}</span>
              <span className="text-muted-foreground"> · {r.customer || r.bookingNumber}</span>
            </span>
            {r.endsAt &&
              (flagOverdue && new Date(r.endsAt).getTime() < Date.now() ? (
                <span className="shrink-0 rounded-full bg-amber-bg px-2 py-0.5 text-xs font-semibold text-amber">
                  Overdue · {timeInZone(r.endsAt, tz)}
                </span>
              ) : (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {endLabel} {timeInZone(r.endsAt, tz)}
                </span>
              ))}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function RightNow({ live, upcoming, tz, className }: { live: LiveRow[]; upcoming: LiveRow[]; tz: string; className?: string }) {
  return (
    <Card title="Right now" icon={<Radio size={15} aria-hidden />} className={className}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">In progress</p>
      <SessionList rows={live} tz={tz} endLabel="until" flagOverdue empty="Nothing running right now." />
      <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Starting in the next 2 hours</p>
      <SessionList rows={upcoming} tz={tz} endLabel="ends" empty="No bookings starting soon." />
    </Card>
  )
}

function Attention({ items }: { items: { key: string; label: string; count: number; href: string; hint: string }[] }) {
  return (
    <Card title="Needs attention" icon={<AlertTriangle size={15} aria-hidden />}>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 py-1 text-sm text-muted-foreground">
          <CheckCircle2 size={16} className="text-mint" aria-hidden /> All clear — nothing is waiting.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((i) => (
            <li key={i.key}>
              <Link href={i.href} className="group flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-accent">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-bg text-sm font-bold tabular-nums text-amber">
                  {i.count}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{i.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{i.hint}</span>
                </span>
                <ArrowRight size={13} aria-hidden className="ml-auto shrink-0 opacity-0 transition group-hover:opacity-100" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

