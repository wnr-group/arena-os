import { LoadingShell, SkeletonCard, SkeletonHeader } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading demo calendar">
      <SkeletonHeader actions={1} />
      <SkeletonCard className="h-[34rem]" />
    </LoadingShell>
  )
}
