import { getCurrentUser } from '@/lib/auth/session'
import { listPlans, listUniversalFeatureKeys } from '@/lib/platform/plans/data'
import { PlanEditor } from '@/components/platform/plans/PlanEditor'

export default async function NewPlanPage() {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const [plans, universal] = await Promise.all([listPlans(), listUniversalFeatureKeys()])
  return <PlanEditor allPlans={plans} universal={universal} />
}
