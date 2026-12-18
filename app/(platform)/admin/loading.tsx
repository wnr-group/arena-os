import { LoadingShell, SkeletonHeader, SkeletonStats, SkeletonTable } from '@/components/platform/ui/skeletons'

/** Companies overview: header, four stat tiles, then the company table. */
export default function Loading() {
  return (
    <LoadingShell label="Loading companies">
      <SkeletonHeader actions={1} />
      <SkeletonStats count={4} />
      <SkeletonTable rows={7} cols={5} />
    </LoadingShell>
  )
}
