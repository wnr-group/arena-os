import { Skeleton, SkeletonPage } from '@/components/ui/Skeleton'

/** Invoice: a narrow document with a letterhead, bill-to block, line items and totals. */
export default function InvoiceLoading() {
  return (
    <SkeletonPage label="Loading invoice" className="max-w-3xl">
      <div className="space-y-5 rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2.5">
            <Skeleton className="h-7 w-44" />
            <Skeleton className="h-4 w-56" />
          </div>
          <Skeleton className="h-6 w-24" />
        </div>
        <Skeleton className="h-16 w-full" />
        <div className="space-y-3 pt-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex justify-between gap-4">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
        <div className="ml-auto w-48 space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      </div>
    </SkeletonPage>
  )
}
