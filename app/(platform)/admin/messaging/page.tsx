import Link from 'next/link'
import { AlertTriangle, ArrowUpRight, Coins, MessageSquare, Search } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { SearchInput } from '@/components/platform/ui/SearchInput'
import { Pagination } from '@/components/platform/ui/Pagination'
import { EmptyState, PageHeader, SectionCard, StatCard, StatusBadge, table } from '@/components/platform/ui/primitives'
import { getCurrentUser } from '@/lib/auth/session'
import { listMessagingOverview } from '@/lib/messaging/admin-data'

const PAGE_SIZE = 25

export default async function MessagingOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>
}) {
  // The layout renders the "platform admins only" screen; return early so no
  // cross-tenant data is fetched for a non-admin. listMessagingOverview() also
  // enforces requirePlatformAdmin() itself.
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const { page: pageParam, q: qParam } = await searchParams
  const q = (qParam ?? '').trim()
  const rows = await listMessagingOverview()
  // Low balances first, so they are easy to spot.
  const sorted = [...rows].sort((a, b) => {
    const low = (r: (typeof rows)[number]) => (r.platformEnabled && r.balance < r.threshold ? 0 : 1)
    return low(a) - low(b) || a.balance - b.balance
  })

  const filtered = q ? sorted.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())) : sorted
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(Math.max(1, Math.floor(Number(pageParam)) || 1), pageCount)
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const enabled = rows.filter((r) => r.platformEnabled).length
  const lowCount = rows.filter((r) => r.platformEnabled && r.balance < r.threshold).length
  const totalCredits = rows.reduce((n, r) => n + r.balance, 0)

  return (
    <div>
      <PageHeader
        title="Messaging credits"
        description="Balance and status per business. Businesses below their warning level are listed first."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Messaging enabled" value={`${enabled} / ${rows.length}`} hint="Businesses switched on" icon={MessageSquare} />
        <StatCard
          label="Low balance"
          value={lowCount}
          hint={lowCount ? 'Need a top-up soon' : 'All balances healthy'}
          icon={AlertTriangle}
          tone={lowCount ? 'warning' : 'success'}
        />
        <StatCard label="Credits held" value={totalCredits.toLocaleString('en-IN')} hint="Across all businesses" icon={Coins} tone="neutral" />
      </div>

      <div className="mb-4 flex">
        <SearchInput placeholder="Search businesses" />
      </div>

      <SectionCard>
        {rows.length === 0 ? (
          <EmptyState icon={MessageSquare} title="No businesses yet" description="Messaging appears here once a company exists." />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Search} title="No matching businesses" description={`Nothing matches “${q}”.`} />
        ) : (
          <div className={table.wrap}>
            <table className={table.root}>
              <thead className={table.head}>
                <tr>
                  <th className={table.th}>Company</th>
                  <th className={table.th}>Messaging</th>
                  <th className={table.th}>Owner switch</th>
                  <th className={cn(table.th, 'text-right')}>Balance</th>
                  <th className={table.th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => {
                  const low = r.platformEnabled && r.balance < r.threshold
                  return (
                    <tr key={r.tenantId} className={table.row}>
                      <td className={cn(table.td, 'font-semibold')}>{r.name}</td>
                      <td className={table.td}>
                        <StatusBadge status={r.platformEnabled ? 'enabled' : 'disabled'} label={r.platformEnabled ? 'Enabled' : 'Disabled'} />
                      </td>
                      <td className={table.td}>
                        <StatusBadge status={r.ownerEnabled ? 'on' : 'off'} label={r.ownerEnabled ? 'On' : 'Off'} />
                      </td>
                      <td className={cn(table.td, 'text-right tabular-nums')}>
                        <span className={low ? 'font-bold text-warning' : 'font-medium'}>{r.balance}</span>
                        {low && (
                          <span className="ml-2 align-middle">
                            <StatusBadge status="low" label="Low" />
                          </span>
                        )}
                      </td>
                      <td className={cn(table.td, 'text-right')}>
                        <Link
                          href={`/admin/companies/${r.tenantId}`}
                          className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                        >
                          Manage <ArrowUpRight size={13} aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination basePath="/admin/messaging" page={page} pageSize={PAGE_SIZE} total={filtered.length} query={q ? { q } : undefined} />
      </SectionCard>
    </div>
  )
}
