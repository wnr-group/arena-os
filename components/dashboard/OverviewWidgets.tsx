import Link from 'next/link'
import { Suspense } from 'react'
import { Activity, AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock, Gauge, IndianRupee, PieChart, Radio, TrendingUp, Trophy, UserCheck } from 'lucide-react'
import type { ActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { getMoneyKpis, getOperationalOverview, PERIODS, type LiveRow, type MoneyKpis, type Period } from '@/lib/dashboard/overview'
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

function KpiSkeleton({ n }: { n: number }) {
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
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

/** Everything the Overview adds above the quick links: one load, one streamed block. */
export function OverviewWidgets({ ctx, enabledModules, period }: { ctx: ActiveContext; enabledModules: string[]; period: Period }) {
  return (
    <Suspense
      key={period}
      fallback={
        <>
          <KpiSkeleton n={isManager(ctx.role) ? 4 : 3} />
          <PanelSkeleton />
        </>
      }
    >
      <Content ctx={ctx} enabledModules={enabledModules} period={period} />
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

async function Content({ ctx, enabledModules, period }: { ctx: ActiveContext; enabledModules: string[]; period: Period }) {
  const [kpis, ops] = await Promise.all([getMoneyKpis(ctx, period), getOperationalOverview(ctx, enabledModules)])
  const money = (n: number) => formatMoney(n, ctx.tenant.currency)
  // Headline figures drop the paise so they never truncate next to a sparkline.
  const money0 = (n: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: ctx.tenant.currency, maximumFractionDigits: 0 }).format(n)
  const tz = ctx.tenant.timezone
  const vs = `vs previous ${period} days`

  return (
    <>
      {kpis ? (
        <section aria-label="Key figures" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi
            icon={<IndianRupee size={18} aria-hidden />}
            label={`Revenue · ${PERIOD_LABEL[period]}`}
            value={money0(kpis.total)}
            delta={pctDelta(kpis.total, kpis.prevTotal)}
            hint={`${vs} · today ${money(kpis.today)}`}
            spark={kpis.days.slice(-12).map((d) => d.net)}
          />
          <Kpi
            icon={<CalendarDays size={18} aria-hidden />}
            label="Bookings"
            value={String(kpis.bookings)}
            delta={pctDelta(kpis.bookings, kpis.prevBookings)}
            hint={`${vs} · ${ops.liveCount} live now`}
            spark={kpis.days.slice(-12).map((d) => d.bookings)}
          />
          <Kpi
            icon={<Gauge size={18} aria-hidden />}
            label="Occupancy"
            value={kpis.occupancyPercent === null ? '—' : `${kpis.occupancyPercent}%`}
            delta={ptsDelta(kpis.occupancyPercent, kpis.prevOccupancyPercent)}
            hint={kpis.occupancyPercent === null ? 'No bookable hours in this period' : vs}
            tint="mint"
          />
          {kpis.month && (
            <Kpi
              icon={<TrendingUp size={18} aria-hidden />}
              label="Net this month"
              value={money0(kpis.month.net)}
              hint={`${money(kpis.month.revenue)} in + ${money(kpis.month.otherIncome)} other − ${money(kpis.month.expenses)} expenses, after payroll`}
              tint={kpis.month.net >= 0 ? 'mint' : 'amber'}
            />
          )}
        </section>
      ) : (
        <section aria-label="Key figures" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Kpi icon={<CalendarDays size={18} aria-hidden />} label="Bookings today" value={String(ops.bookingsToday)} hint={`${ops.upcomingCount} starting in the next 2 hours`} />
          <Kpi icon={<Radio size={18} aria-hidden />} label="Live now" value={String(ops.liveCount)} hint="Sessions and tables in use" tint="mint" />
          <Kpi
            icon={<AlertTriangle size={18} aria-hidden />}
            label="Needs attention"
            value={String(ops.attention.reduce((a, i) => a + i.count, 0))}
            hint="Items waiting on someone"
            tint="amber"
          />
        </section>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {kpis && (
          <Card title={`Revenue trend · ${PERIOD_LABEL[period]}`} icon={<Activity size={15} aria-hidden />} className="lg:col-span-2">
            <TrendChart days={kpis.days} prevDays={kpis.prevDays} currency={ctx.tenant.currency} />
          </Card>
        )}
        <div className={cn('flex min-w-0 flex-col gap-4', !kpis && 'lg:col-span-3 lg:grid lg:grid-cols-2')}>
          <Attention items={ops.attention} />
          {ops.staff && (
            <Card title="Team today" icon={<UserCheck size={15} aria-hidden />}>
              <p className="text-2xl font-bold tabular-nums">{ops.staff.onShiftNow}</p>
              <p className="text-xs text-muted-foreground">on shift now · {ops.staff.clockedInToday} clocked in today</p>
              <Link href="/dashboard/attendance" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                Open attendance <ArrowRight size={12} aria-hidden />
              </Link>
            </Card>
          )}
        </div>

        <RightNow live={ops.live} upcoming={ops.upcoming} tz={tz} className={kpis ? 'lg:col-span-2' : 'lg:col-span-3'} />
        {kpis && <Split kpis={kpis} money={money} />}

        {kpis && (
          <>
            <Card title="Peak hours" icon={<Clock size={15} aria-hidden />} className="lg:col-span-2">
              <HourColumns hours={kpis.peakHours} />
            </Card>
            <Card title="Most used resources" icon={<Trophy size={15} aria-hidden />}>
              <RankedBars
                rows={kpis.topResources.map((r) => ({ label: r.name, sub: r.type, value: r.hours, display: String(r.hours) }))}
                unit="hrs"
              />
            </Card>
          </>
        )}
      </div>
    </>
  )
}

function Split({ kpis, money }: { kpis: MoneyKpis; money: (n: number) => string }) {
  const slices = [
    { label: 'Bookings', value: kpis.split.booking, color: 'var(--chart-1)' },
    { label: 'Food & drinks', value: kpis.split.food, color: 'var(--chart-2)' },
    { label: 'Memberships', value: kpis.split.membership, color: 'var(--chart-3)' },
    { label: 'Service charge', value: kpis.split.serviceCharge, color: 'var(--chart-4)' },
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

