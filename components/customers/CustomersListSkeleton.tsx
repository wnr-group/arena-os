import { SkeletonListPage } from '@/components/ui/Skeleton'

/**
 * The one skeleton for the customers list. Used by both the route's loading.tsx
 * and the page's Suspense fallback, so the tab click and a search/page change
 * show the same thing instead of two different skeletons back to back.
 */
export function CustomersListSkeleton() {
  return <SkeletonListPage label="Loading customers" action search rows={10} cols={5} />
}
