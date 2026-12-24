import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function ExpensesLoading() {
  return <SkeletonListPage label="Loading expenses" action stats={3} chips={4} rows={8} cols={5} />
}
