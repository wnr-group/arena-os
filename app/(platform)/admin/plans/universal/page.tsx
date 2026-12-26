import { getCurrentUser } from '@/lib/auth/session'
import { listPlans, listUniversalFeatureKeys } from '@/lib/platform/plans/data'
import { UniversalFeaturesEditor } from '@/components/platform/plans/UniversalFeaturesEditor'

export default async function UniversalFeaturesPage() {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const [plans, universal] = await Promise.all([listPlans(), listUniversalFeatureKeys()])
  return <UniversalFeaturesEditor initial={universal} plans={plans} />
}
