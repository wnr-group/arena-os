import { cn } from '@/lib/utils/cn'

/**
 * Loading-state building blocks. One shimmer (`.skeleton-shimmer` in
 * globals.css, tinted with the brand wine) so every route's loading.tsx reads
 * as the same system — and mirrors the real page shape so nothing jumps when
 * the data arrives.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton-shimmer rounded-md', className)} />
}

/** Wrapper for a whole-page skeleton: announces the busy state once to screen readers. */
export function SkeletonPage({
  label = 'Loading page',
  className,
  children,
}: {
  label?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cn('page-enter px-4 py-8 sm:px-6 lg:px-8', className)}
    >
      <span className="sr-only">Loading…</span>
      {children}
    </div>
  )
}

/** Title + subtitle + optional action button, matching PageHeader. */
export function SkeletonHeader({ action = false }: { action?: boolean }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-2.5">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      {action ? <Skeleton className="h-9 w-32 rounded-lg" /> : null}
    </div>
  )
}

export function SkeletonStatCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card px-4 py-4 shadow-sm">
          <div className="flex items-start justify-between">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="size-8 rounded-lg" />
          </div>
          <Skeleton className="mt-4 h-7 w-24" />
          <Skeleton className="mt-2.5 h-3 w-32 max-w-full" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonTable({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  const widths = ['w-1/4', 'w-1/6', 'w-1/5', 'w-16', 'w-1/6']
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex items-center gap-4 border-b border-border bg-muted/50 px-4 py-3">
        {Array.from({ length: cols }).map((_, c) => (
          <Skeleton key={c} className={cn('h-3 bg-border/60', widths[c % widths.length], c === cols - 1 && 'ml-auto')} />
        ))}
      </div>
      <div className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-4 px-4 py-3.5">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            {Array.from({ length: cols }).map((_, c) => (
              <Skeleton key={c} className={cn('h-4', widths[c % widths.length], c === cols - 1 && 'ml-auto')} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** A settings-style card: icon tile, title, description, a few fields, save bar. */
export function SkeletonSettingsCard({ fields = 3 }: { fields?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex items-start gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
        <Skeleton className="size-10 shrink-0 rounded-xl" />
        <div className="flex-1 space-y-2.5 pt-1">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3.5 w-3/4" />
        </div>
      </div>
      <div className="space-y-4 px-5 py-5 sm:px-6">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-border bg-muted/40 px-5 py-3.5 sm:px-6">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-9 w-28 rounded-lg" />
      </div>
    </div>
  )
}

/** Grid of content cards (menus, resources, kitchen tickets…). */
export function SkeletonCardGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <Skeleton className="h-28 w-full rounded-none" />
          <div className="space-y-2.5 p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3.5 w-full" />
            <div className="flex gap-2 pt-1">
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-12 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Search box, filter chips and an action button — the row most list pages put under the header. */
export function SkeletonToolbar({ search = true, chips = 0, action = false }: { search?: boolean; chips?: number; action?: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      {search ? <Skeleton className="h-10 min-w-[220px] flex-1 rounded-lg sm:max-w-sm" /> : null}
      {chips > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: chips }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-20 rounded-full" />
          ))}
        </div>
      ) : null}
      {action ? <Skeleton className="ml-auto h-10 w-32 rounded-lg" /> : null}
    </div>
  )
}

/**
 * Whole-page skeleton for the common list page: header, optional stat cards,
 * optional search/filter row, then a table. Each route's loading.tsx passes only
 * the parts its real page has, so the skeleton matches that page's structure.
 */
export function SkeletonListPage({
  label,
  action = false,
  stats = 0,
  search = false,
  chips = 0,
  toolbarAction = false,
  rows = 8,
  cols = 5,
}: {
  label: string
  action?: boolean
  stats?: number
  search?: boolean
  chips?: number
  toolbarAction?: boolean
  rows?: number
  cols?: number
}) {
  return (
    <SkeletonPage label={label}>
      <SkeletonHeader action={action} />
      {stats > 0 ? (
        <div className="mb-6">
          <SkeletonStatCards count={stats} />
        </div>
      ) : null}
      {search || chips > 0 || toolbarAction ? <SkeletonToolbar search={search} chips={chips} action={toolbarAction} /> : null}
      <SkeletonTable rows={rows} cols={cols} />
    </SkeletonPage>
  )
}
