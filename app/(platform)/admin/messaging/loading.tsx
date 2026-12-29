import { LoadingShell, SkeletonHeader, SkeletonStats, SkeletonTable } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading messaging credits">
      <SkeletonHeader />
      <SkeletonStats count={3} className="lg:grid-cols-3" />
      <SkeletonTable rows={6} cols={5} />
    </LoadingShell>
  )
}
