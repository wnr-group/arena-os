import { LoadingShell, SkeletonChart, SkeletonHeader, SkeletonStats, SkeletonTable } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading platform billing">
      <SkeletonHeader actions={1} />
      <SkeletonStats count={4} />
      <SkeletonChart />
      <SkeletonTable rows={5} cols={4} />
    </LoadingShell>
  )
}
