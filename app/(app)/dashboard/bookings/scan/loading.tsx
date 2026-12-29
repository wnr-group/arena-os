import { Skeleton, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

export default function ScanLoading() {
  return (
    <SkeletonPage label="Loading scanner" className="max-w-2xl">
      <SkeletonHeader />
      <Skeleton className="aspect-video w-full rounded-xl" />
      <Skeleton className="mt-4 h-10 w-full rounded-lg" />
    </SkeletonPage>
  )
}
