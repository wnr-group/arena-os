import { LoadingShell, SkeletonCard, SkeletonHeader } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading demo booking">
      <SkeletonHeader description />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SkeletonCard className="h-40" />
          <SkeletonCard className="h-56" />
        </div>
        <SkeletonCard className="h-72" />
      </div>
    </LoadingShell>
  )
}
