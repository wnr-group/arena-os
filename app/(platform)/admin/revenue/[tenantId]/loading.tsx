import { LoadingShell, SkeletonHeader, SkeletonStats, SkeletonTable } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading business billing">
      <SkeletonHeader actions={1} />
      <SkeletonStats count={3} className="lg:grid-cols-3" />
      <SkeletonTable rows={5} cols={5} />
    </LoadingShell>
  )
}
