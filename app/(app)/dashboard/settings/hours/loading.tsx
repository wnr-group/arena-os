import { Skeleton, SkeletonHeader, SkeletonPage, SkeletonSettingsCard } from '@/components/ui/Skeleton'

/** Hours settings: a seven-day open/close grid, then the smaller setting cards. */
export default function HoursLoading() {
  return (
    <SkeletonPage label="Loading hours" className="max-w-3xl">
      <SkeletonHeader />
      <div className="mb-5 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-3.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-6 w-11 rounded-full" />
            <Skeleton className="ml-auto h-9 w-24 rounded-lg" />
            <Skeleton className="h-9 w-24 rounded-lg" />
          </div>
        ))}
      </div>
      <div className="space-y-5">
        <SkeletonSettingsCard fields={1} />
        <SkeletonSettingsCard fields={2} />
      </div>
    </SkeletonPage>
  )
}
