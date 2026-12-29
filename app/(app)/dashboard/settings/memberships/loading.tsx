import { SkeletonListPage } from '@/components/ui/Skeleton'

/** A settings list page: header with an add button, then the table. */
export default function MembershipsLoading() {
  return <SkeletonListPage label="Loading memberships" action rows={6} cols={5} />
}
