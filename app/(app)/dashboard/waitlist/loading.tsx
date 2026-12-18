import { SkeletonListPage } from '@/components/ui/Skeleton'

export default function WaitlistLoading() {
  return <SkeletonListPage label="Loading waitlist" action rows={6} cols={4} />
}
