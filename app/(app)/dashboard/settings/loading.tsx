import { SkeletonHeader, SkeletonPage, SkeletonSettingsCard } from '@/components/ui/Skeleton'

/** Settings pages are stacks of form cards — skeleton them as such. */
export default function SettingsLoading() {
  return (
    <SkeletonPage label="Loading settings" className="max-w-3xl">
      <SkeletonHeader />
      <div className="space-y-5">
        <SkeletonSettingsCard fields={3} />
        <SkeletonSettingsCard fields={2} />
      </div>
    </SkeletonPage>
  )
}
