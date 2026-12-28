import { LoadingShell, SkeletonForm, SkeletonHeader } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading availability">
      <SkeletonHeader />
      <SkeletonForm fields={6} />
    </LoadingShell>
  )
}
