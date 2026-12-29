import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function InventoryLoading() {
  return <SkeletonListPage label="Loading inventory" action search rows={10} cols={6} />
}
