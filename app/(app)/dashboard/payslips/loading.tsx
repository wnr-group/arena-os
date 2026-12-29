import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function PayslipsLoading() {
  return <SkeletonListPage label="Loading payslips" rows={8} cols={5} />
}
