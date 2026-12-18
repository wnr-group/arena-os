import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function AttendanceLoading() {
  return <SkeletonListPage label="Loading attendance" stats={4} rows={8} cols={5} />
}
