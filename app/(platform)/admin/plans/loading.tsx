import { LoadingShell, SkeletonCard, SkeletonHeader, Skel } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading plans">
      <SkeletonHeader actions={1} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <SkeletonCard key={i}>
            <div className="space-y-3 p-5">
              <Skel className="h-8 w-28" />
              <Skel className="h-3 w-full" />
              <Skel className="h-3 w-4/5" />
              <Skel className="h-3 w-3/5" />
            </div>
          </SkeletonCard>
        ))}
      </div>
    </LoadingShell>
  )
}
