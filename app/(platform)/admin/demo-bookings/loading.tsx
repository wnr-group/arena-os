import { LoadingShell, SkeletonHeader, SkeletonStats, SkeletonTable } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading demo bookings">
      <SkeletonHeader actions={1} />
      <SkeletonStats count={6} className="lg:grid-cols-3" />
      <SkeletonTable rows={8} cols={7} />
    </LoadingShell>
  )
}
