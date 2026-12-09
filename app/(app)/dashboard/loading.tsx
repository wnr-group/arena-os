import { Skeleton } from '@/components/ui/Skeleton'

/** Mirrors the dashboard home: wine hero, then numbered step cards. */
export default function DashboardLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading dashboard" className="page-enter pb-12">
      <span className="sr-only">Loading…</span>
      <div className="bg-[linear-gradient(135deg,#3a0f1c_0%,#6f1a34_55%,#2a1015_100%)]">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[1.1fr_1fr] lg:px-8">
          <div className="space-y-4">
            <Skeleton className="h-6 w-40 rounded-full bg-white/15" />
            <Skeleton className="h-12 w-full max-w-md bg-white/15" />
            <Skeleton className="h-4 w-full max-w-lg bg-white/15" />
            <Skeleton className="h-4 w-2/3 bg-white/15" />
            <div className="flex gap-3 pt-2">
              <Skeleton className="h-11 w-40 rounded-xl bg-white/20" />
              <Skeleton className="h-11 w-40 rounded-xl bg-white/10" />
            </div>
          </div>
          <div className="space-y-2 rounded-2xl bg-card p-5 shadow-2xl">
            <Skeleton className="h-4 w-32" />
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-4 pt-14 sm:px-6 lg:px-8">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
            <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.4fr_1fr]">
              <div className="space-y-3">
                <Skeleton className="size-11 rounded-xl" />
                <Skeleton className="h-7 w-56" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </div>
              <div className="space-y-3 self-center">
                {Array.from({ length: 3 }).map((_, j) => (
                  <Skeleton key={j} className="h-4 w-44" />
                ))}
              </div>
            </div>
            <div className="flex gap-2 border-t border-border bg-accent/50 px-6 py-4 sm:px-8">
              {Array.from({ length: 3 }).map((_, j) => (
                <Skeleton key={j} className="h-8 w-28 rounded-full" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
