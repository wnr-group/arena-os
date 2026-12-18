import { Skeleton, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

/** Reservations: header with actions, the day switcher, then the reservation rows for that day. */
export default function ReservationsLoading() {
  return (
    <SkeletonPage label="Loading reservations">
      <SkeletonHeader action />
      <div className="mb-5 flex items-center gap-2">
        <Skeleton className="size-9 rounded-md" />
        <Skeleton className="h-6 w-36" />
        <Skeleton className="size-9 rounded-md" />
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-4">
            <Skeleton className="h-6 w-16" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3.5 w-56 max-w-full" />
            </div>
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="hidden h-9 w-24 rounded-lg sm:block" />
          </div>
        ))}
      </div>
    </SkeletonPage>
  )
}
