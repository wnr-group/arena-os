'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Building2, ChevronLeft, ChevronRight, Search, SearchX } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { EmptyState, SectionCard, StatusBadge, table } from '@/components/platform/ui/primitives'

export type CompanyRow = {
  id: string
  name: string
  slug: string
  industry: string
  status: string
  memberCount: number
  createdAt: string
}

const FILTERS = ['all', 'active', 'trial', 'suspended', 'cancelled'] as const
type Filter = (typeof FILTERS)[number]
const PAGE_SIZE = 25

/** Searchable, filterable company list. Same data and "Manage" link as before. */
export function CompaniesTable({
  rows,
  domain,
  industryLabels,
}: {
  rows: CompanyRow[]
  domain: string
  industryLabels: Record<string, string>
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length }
    for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1
    return c
  }, [rows])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (filter === 'all' || r.status === filter) &&
        (!q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)),
    )
  }, [rows, query, filter])

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const visible = shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)

  return (
    <SectionCard>
      <div className="flex flex-col gap-3 border-b px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => {
                setFilter(f)
                setPage(0)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors',
                filter === f ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {f}
              <span className="rounded-md bg-background/70 px-1.5 text-[0.68rem] tabular-nums">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Search companies</span>
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle-foreground" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(0)
            }}
            placeholder="Search by name or subdomain…"
            className="h-9 w-full rounded-lg border bg-background pl-9 pr-3 text-sm outline-none transition-shadow placeholder:text-subtle-foreground focus:ring-2 focus:ring-ring"
          />
        </label>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Building2} title="No companies yet" description="Create the first company to get started." />
      ) : shown.length === 0 ? (
        <EmptyState icon={SearchX} title="No matching companies" description="Try a different search or status filter." />
      ) : (
        <div className={table.wrap}>
          <table className={table.root}>
            <thead className={table.head}>
              <tr>
                <th className={table.th}>Company</th>
                <th className={table.th}>Industry</th>
                <th className={cn(table.th, 'text-right')}>Members</th>
                <th className={table.th}>Status</th>
                <th className={table.th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id} className={table.row}>
                  <td className={table.td}>
                    <Link href={`/admin/companies/${c.id}`} className="group flex items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-sm font-bold text-primary">
                        {c.name.trim().charAt(0).toUpperCase() || '?'}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold group-hover:text-primary">{c.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {c.slug}.{domain}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className={cn(table.td, 'text-muted-foreground')}>{industryLabels[c.industry] ?? c.industry}</td>
                  <td className={cn(table.td, 'text-right tabular-nums text-muted-foreground')}>{c.memberCount}</td>
                  <td className={table.td}>
                    <StatusBadge status={c.status} />
                  </td>
                  <td className={cn(table.td, 'text-right')}>
                    <Link
                      href={`/admin/companies/${c.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                    >
                      Manage <ArrowUpRight size={13} aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {shown.length > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-3 border-t px-5 py-3 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {current * PAGE_SIZE + 1}–{Math.min((current + 1) * PAGE_SIZE, shown.length)} of {shown.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage(current - 1)}
              disabled={current === 0}
              aria-label="Previous page"
              className="inline-flex size-8 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <ChevronLeft size={15} aria-hidden />
            </button>
            <span className="px-1 tabular-nums">
              Page {current + 1} of {pages}
            </span>
            <button
              onClick={() => setPage(current + 1)}
              disabled={current >= pages - 1}
              aria-label="Next page"
              className="inline-flex size-8 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <ChevronRight size={15} aria-hidden />
            </button>
          </div>
        </div>
      )}
    </SectionCard>
  )
}
