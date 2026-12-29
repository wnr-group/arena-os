import { Skeleton, SkeletonHeader, SkeletonPage, SkeletonStatCards, SkeletonTable } from '@/components/ui/Skeleton'

export default function ReportsLoading() {
  return (
    <SkeletonPage label="Loading report">
      <SkeletonHeader action />
      <div className="mb-5 flex flex-wrap gap-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-24 rounded-full" />
        ))}
      </div>
      <SkeletonStatCards />
      <div className="mt-6 rounded-xl border border-border bg-card p-5 shadow-sm">
        <Skeleton className="h-4 w-40" />
        <div className="mt-5 flex h-48 items-end gap-3">
          {[40, 65, 50, 80, 55, 90, 70, 60, 85, 45].map((h, i) => (
            <Skeleton key={i} className="flex-1 rounded-t-md rounded-b-none" />
          ))}
        </div>
      </div>
      <div className="mt-6">
        <SkeletonTable rows={4} />
      </div>
    </SkeletonPage>
  )
}
