import { SkeletonListPage } from '@/components/ui/Skeleton'

/** A settings list page: header with an add button, then the table. */
export default function TeamLoading() {
  return <SkeletonListPage label="Loading team" action rows={6} cols={5} />
}
