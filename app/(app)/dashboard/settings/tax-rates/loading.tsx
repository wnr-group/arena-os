import { SkeletonListPage } from '@/components/ui/Skeleton'

/** A settings list page: header with an add button, then the table. */
export default function TaxRatesLoading() {
  return <SkeletonListPage label="Loading tax rates" action rows={6} cols={5} />
}
