import { LoadingShell, SkeletonForm, SkeletonHeader, SkeletonTable } from '@/components/platform/ui/skeletons'

export default function Loading() {
  return (
    <LoadingShell label="Loading company">
      <SkeletonHeader actions={2} />
      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <SkeletonForm fields={4} />
        <SkeletonTable rows={4} cols={3} />
      </div>
      <SkeletonForm fields={2} />
    </LoadingShell>
  )
}
