import { Skeleton, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

/** Weekly roster: header, week switcher, then a staff-by-day grid. */
export default function RosterLoading() {
  return (
    <SkeletonPage label="Loading roster">
      <SkeletonHeader action />
      <div className="mb-5 flex items-center gap-2">
        <Skeleton className="size-9 rounded-md" />
        <Skeleton className="h-6 w-44" />
        <Skeleton className="size-9 rounded-md" />
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="grid grid-cols-[10rem_repeat(7,minmax(0,1fr))] gap-px border-b border-border bg-muted/50 px-4 py-3">
          <span />
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="mx-auto h-3 w-10" />
          ))}
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: 6 }).map((_, r) => (
            <div key={r} className="grid grid-cols-[10rem_repeat(7,minmax(0,1fr))] items-center gap-2 px-4 py-3">
              <div className="flex items-center gap-2">
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
              {Array.from({ length: 7 }).map((_, c) => (
                <Skeleton key={c} className="h-8 rounded-md" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  )
}
