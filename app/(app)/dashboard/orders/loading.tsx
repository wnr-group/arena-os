import { Skeleton, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

export default function OrdersLoading() {
  return (
    <SkeletonPage label="Loading orders" className="max-w-4xl">
      <SkeletonHeader />
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-sm">
            <Skeleton className="size-11 shrink-0 rounded-xl" />
            <div className="flex-1 space-y-2.5">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        ))}
      </div>
    </SkeletonPage>
  )
}
