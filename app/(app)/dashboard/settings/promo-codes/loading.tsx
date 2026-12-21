import { SkeletonListPage } from '@/components/ui/Skeleton'

/** A settings list page: header with an add button, then the table. */
export default function PromoCodesLoading() {
  return <SkeletonListPage label="Loading promo codes" action rows={6} cols={5} />
}
