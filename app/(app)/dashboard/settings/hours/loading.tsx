import { Skeleton, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

function SkeletonSection({ children, footer = true }: { children: React.ReactNode; footer?: boolean }) {
  return (
    <div className="grid gap-4 py-8 first:pt-2 xl:grid-cols-[14rem_minmax(0,1fr)] xl:gap-8">
      <div className="space-y-2.5">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-3.5 w-48 max-w-full" />
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="p-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-between border-t border-border bg-muted/40 px-5 py-3">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        )}
      </div>
    </div>
  )
}

/** Hours settings: a seven-day open/close grid, then the smaller setting sections. */
export default function HoursLoading() {
  return (
    <SkeletonPage label="Loading hours" className="max-w-5xl">
      <SkeletonHeader />
      <div className="mt-6 divide-y divide-border">
        <SkeletonSection>
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-7 w-44 rounded-lg" />
                <Skeleton className="ml-auto h-9 w-24 rounded-lg" />
              </div>
            ))}
          </div>
        </SkeletonSection>
        <SkeletonSection>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-20 rounded-full" />
            ))}
          </div>
        </SkeletonSection>
        <SkeletonSection>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-16 rounded-full" />
            ))}
          </div>
        </SkeletonSection>
      </div>
    </SkeletonPage>
  )
}
