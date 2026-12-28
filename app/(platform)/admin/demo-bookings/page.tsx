import Link from 'next/link'
import { ArrowDown, ArrowUp, CalendarCheck, CalendarClock, CheckCircle2, Clock, Inbox, PhoneCall, Search, XCircle } from 'lucide-react'
import { getCurrentUser } from '@/lib/auth/session'
import { EmptyState, PageHeader, SectionCard, StatCard, table } from '@/components/platform/ui/primitives'
import { Pagination } from '@/components/platform/ui/Pagination'
import { DemoFilters } from '@/components/platform/demo/DemoFilters'
import { DemoStatusBadge, fmtDate, fmtTime, venueText } from '@/components/platform/demo/shared'
import { DEMO_STATUSES, automateLabel, problemLabel, systemLabel, windowLabel, type DemoStatus } from '@/lib/demo/constants'
import { bookingStats, listBookings, type DemoListFilters } from '@/lib/demo/service'
import { requirePlatformAdmin } from '@/lib/platform/guard'

const PAGE_SIZE = 20
const SORTS = ['created', 'scheduled', 'name', 'status'] as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

type Search = { page?: string; q?: string; status?: string; from?: string; to?: string; sort?: string; dir?: string }

export default async function DemoBookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  // The layout shows the "platform admins only" screen; return early so no cross-tenant data is fetched
  // for a non-admin. The service calls below sit behind requirePlatformAdmin() as well.
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null
  await requirePlatformAdmin()

  const sp = await searchParams
  const sort = (SORTS as readonly string[]).includes(sp.sort ?? '') ? (sp.sort as (typeof SORTS)[number]) : 'created'
  const dir = sp.dir === 'asc' ? 'asc' : 'desc'
  const filters: DemoListFilters = {
    q: sp.q?.trim() || undefined,
    status: (DEMO_STATUSES as readonly string[]).includes(sp.status ?? '') ? (sp.status as DemoStatus) : undefined,
    from: sp.from && DATE.test(sp.from) ? sp.from : undefined,
    to: sp.to && DATE.test(sp.to) ? sp.to : undefined,
    sort,
    dir,
    page: Math.max(1, Math.floor(Number(sp.page)) || 1),
    pageSize: PAGE_SIZE,
  }

  const [stats, list] = await Promise.all([bookingStats(), listBookings(filters)])
  const { rows, total, timezone } = list
  const filtered = !!(filters.q || filters.status || filters.from || filters.to)

  const carry: Record<string, string> = {}
  for (const k of ['q', 'status', 'from', 'to'] as const) if (sp[k]) carry[k] = sp[k]!
  const sortHref = (key: string) => {
    const p = new URLSearchParams(carry)
    p.set('sort', key)
    p.set('dir', sort === key && dir === 'desc' ? 'asc' : 'desc')
    return `/admin/demo-bookings?${p.toString()}`
  }
  const pageQuery = { ...carry, ...(sp.sort ? { sort } : {}), ...(sp.dir ? { dir } : {}) }

  const th = (label: string, key?: string) => (
    <th className={`${table.th} whitespace-nowrap`} aria-sort={key && sort === key ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      {key ? (
        <Link href={sortHref(key)} className="inline-flex items-center gap-1 hover:text-foreground">
          {label}
          {sort === key && (dir === 'asc' ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />)}
        </Link>
      ) : (
        label
      )}
    </th>
  )

  return (
    <div>
      <PageHeader
        title="Demo bookings"
        description="Requests from the Book a demo form. A request stays pending until you confirm an actual date and time."
        actions={
          <Link href="/admin/demo-calendar" className="inline-flex items-center gap-2 rounded-lg border bg-card px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted">
            <CalendarClock size={15} aria-hidden /> Calendar
          </Link>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Total demo requests" value={stats.total} icon={Inbox} tone="neutral" />
        <StatCard label="Pending requests" value={stats.pending} hint={stats.pending ? 'Waiting for you to confirm a time' : 'Nothing waiting'} icon={Clock} tone={stats.pending ? 'warning' : 'success'} />
        <StatCard label="Confirmed demos" value={stats.confirmed} hint="Confirmed or rescheduled" icon={CalendarCheck} tone="success" />
        <StatCard label="Upcoming demos" value={stats.upcoming} hint="Still to happen" icon={PhoneCall} />
        <StatCard label="Completed demos" value={stats.completed} icon={CheckCircle2} tone="neutral" />
        <StatCard label="Cancelled demos" value={stats.cancelled} icon={XCircle} tone="neutral" />
      </div>

      <DemoFilters />

      <SectionCard>
        {total === 0 && !filtered ? (
          <EmptyState icon={Inbox} title="No demo requests yet" description="Requests appear here as soon as a visitor books a demo from the website." />
        ) : total === 0 ? (
          <EmptyState icon={Search} title="No matching requests" description="Nothing matches those filters. Clear them to see every request." />
        ) : (
          <div className={table.wrap}>
            <table className={table.root}>
              <thead className={table.head}>
                <tr>
                  {th('Reference')}
                  {th('Customer', 'name')}
                  {th('Email')}
                  {th('Phone / WhatsApp')}
                  {th('Venue type')}
                  {th('Business')}
                  {th('Biggest problem')}
                  {th('Current system')}
                  {th('Wants to automate')}
                  {th('Contact window (IST)')}
                  {th('Demo date', 'scheduled')}
                  {th('Demo time')}
                  {th('Representative')}
                  {th('Status', 'status')}
                  {th('Requested', 'created')}
                  <th className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const dash = <span className="text-subtle-foreground">—</span>
                  return (
                    <tr key={r.id} className={table.row}>
                      <td className={`${table.td} whitespace-nowrap font-mono text-xs font-semibold`}>{r.reference}</td>
                      <td className={`${table.td} whitespace-nowrap font-medium`}>{r.fullName}</td>
                      <td className={table.td}>{r.email}</td>
                      <td className={`${table.td} whitespace-nowrap`}>{r.phone}</td>
                      <td className={table.td}>{venueText(r.survey) ?? dash}</td>
                      <td className={table.td}>{r.businessName ?? dash}</td>
                      <td className={table.td}>{problemLabel(r.survey?.problem) ?? dash}</td>
                      <td className={table.td}>{systemLabel(r.survey?.currentSystem) ?? dash}</td>
                      <td className={table.td}>{automateLabel(r.survey?.automateFirst) ?? dash}</td>
                      <td className={`${table.td} whitespace-nowrap`}>{windowLabel(r.preferredWindow)}</td>
                      <td className={`${table.td} whitespace-nowrap`}>{r.scheduledStart ? fmtDate(r.scheduledStart, timezone) : dash}</td>
                      <td className={`${table.td} whitespace-nowrap`}>{r.scheduledStart ? fmtTime(r.scheduledStart, timezone) : dash}</td>
                      <td className={`${table.td} whitespace-nowrap`}>{r.representativeName ?? dash}</td>
                      <td className={table.td}>
                        <DemoStatusBadge status={r.status} />
                      </td>
                      <td className={`${table.td} whitespace-nowrap text-muted-foreground`}>{fmtDate(r.createdAt, timezone)}</td>
                      <td className={`${table.td} text-right`}>
                        <Link href={`/admin/demo-bookings/${r.id}`} className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-muted">
                          {r.status === 'pending' ? 'Review' : 'View'}
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination basePath="/admin/demo-bookings" page={list.page} pageSize={PAGE_SIZE} total={total} query={pageQuery} />
      </SectionCard>
    </div>
  )
}
