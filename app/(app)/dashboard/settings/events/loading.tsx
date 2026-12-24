import { SkeletonListPage } from '@/components/ui/Skeleton'

/** A settings list page: header with an add button, then the table. */
export default function EventsLoading() {
  return <SkeletonListPage label="Loading events" action rows={6} cols={5} />
}
