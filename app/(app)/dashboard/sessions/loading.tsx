import { Skeleton, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

/** Live sessions: header with Refresh, then a grid of running-session cards with a timer and actions. */
export default function SessionsLoading() {
  return (
    <SkeletonPage label="Loading sessions">
      <SkeletonHeader action />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3.5 w-24" />
              </div>
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
            <Skeleton className="mt-5 h-9 w-28" />
            <div className="mt-5 flex gap-2">
              <Skeleton className="h-9 flex-1 rounded-lg" />
              <Skeleton className="h-9 flex-1 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  )
}
