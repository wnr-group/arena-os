import { Skeleton, SkeletonHeader, SkeletonPage, SkeletonStatCards, SkeletonTable } from '@/components/ui/Skeleton'

/**
 * Shown the instant a dashboard tab is chosen, while the next page renders on
 * the server. Mirrors the shape most pages open with — heading, stat cards, a
 * table. Routes with a different shape have their own loading.tsx.
 */
export default function AppLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeader action />
      <SkeletonStatCards />
      <div className="mt-6 flex gap-2">
        <Skeleton className="h-9 w-64 max-w-full rounded-lg" />
        <Skeleton className="h-9 w-24 rounded-lg" />
      </div>
      <div className="mt-4">
        <SkeletonTable />
      </div>
    </SkeletonPage>
  )
}
