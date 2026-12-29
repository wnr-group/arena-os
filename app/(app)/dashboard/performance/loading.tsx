import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function PerformanceLoading() {
  return <SkeletonListPage label="Loading performance" stats={4} chips={4} rows={8} cols={6} />
}
