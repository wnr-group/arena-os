import { Skeleton, SkeletonPage } from '@/components/ui/Skeleton'

/** Record a past booking: title, the short explainer, then a form and the bill box. */
export default function BackdatedBookingLoading() {
  return (
    <SkeletonPage label="Loading past booking form" className="max-w-2xl">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-3 h-8 w-64" />
      <div className="mt-3 space-y-2">
        <Skeleton className="h-4 w-full" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 w-5/6" />
        ))}
      </div>
      <div className="mt-6 space-y-5">
        {[2, 3, 2].map((cols, g) => (
          <div key={g} className={`grid gap-4 ${cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {Array.from({ length: cols }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
            ))}
          </div>
        ))}
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="flex justify-end">
          <Skeleton className="h-10 w-36 rounded-lg" />
        </div>
      </div>
    </SkeletonPage>
  )
}
