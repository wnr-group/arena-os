import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function CustomersLoading() {
  return <SkeletonListPage label="Loading customers" action search rows={10} cols={5} />
}
