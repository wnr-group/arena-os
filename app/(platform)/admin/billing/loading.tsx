import { LoadingShell, SkeletonForm, SkeletonHeader } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading billing settings">
      <div className="mx-auto max-w-3xl">
        <SkeletonHeader />
        <SkeletonForm fields={4} />
        <SkeletonForm fields={5} />
      </div>
    </LoadingShell>
  )
}
