import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function IncomeLoading() {
  return <SkeletonListPage label="Loading income" action stats={3} chips={4} rows={8} cols={5} />
}
