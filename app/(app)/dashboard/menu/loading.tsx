import { Skeleton, SkeletonCardGrid, SkeletonHeader, SkeletonPage } from '@/components/ui/Skeleton'

export default function MenuLoading() {
  return (
    <SkeletonPage label="Loading menu">
      <SkeletonHeader action />
      <div className="mb-5 flex gap-2">
        <Skeleton className="h-9 w-64 max-w-full rounded-lg" />
        <Skeleton className="h-9 w-24 rounded-lg" />
      </div>
      <SkeletonCardGrid />
    </SkeletonPage>
  )
}
