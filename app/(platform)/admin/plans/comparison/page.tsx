import { getCurrentUser } from '@/lib/auth/session'
import { getAdminComparison } from '@/lib/platform/plans/comparison'
import { ComparisonManager } from '@/components/platform/plans/ComparisonManager'

export default async function ComparisonPage() {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const initial = await getAdminComparison()
  return <ComparisonManager initial={initial} />
}
