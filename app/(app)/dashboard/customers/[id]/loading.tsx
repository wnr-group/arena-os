import { Skeleton, SkeletonStatCards, SkeletonTable } from '@/components/ui/Skeleton'

/**
 * Customer profile. Mirrors CustomerProfile — back link, header card, four
 * stat cards, then the history table beside a details sidebar — built from the
 * same shared skeleton pieces as every other tab.
 */
export default function CustomerProfileLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading customer"
      className="page-enter mx-auto max-w-6xl px-6 py-6"
    >
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-4 w-28" />

      <div className="mt-3 flex items-start gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
        <Skeleton className="size-16 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2.5 pt-1">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-64 max-w-full" />
          <div className="flex gap-2 pt-1">
            <Skeleton className="h-6 w-16 rounded-full" />
            <Skeleton className="h-6 w-12 rounded-full" />
          </div>
        </div>
      </div>

      <div className="mt-4">
        <SkeletonStatCards count={4} />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Skeleton className="h-5 w-36" />
          <SkeletonTable rows={5} cols={5} />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-5 w-24" />
          <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 shadow-sm">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
