import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/session'
import { listPlans, listUniversalFeatureKeys } from '@/lib/platform/plans/data'
import { PlanEditor } from '@/components/platform/plans/PlanEditor'

export default async function EditPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const { id } = await params
  const [plans, universal] = await Promise.all([listPlans(), listUniversalFeatureKeys()])
  const plan = plans.find((p) => p.id === id)
  if (!plan) notFound()
  return <PlanEditor plan={plan} allPlans={plans} universal={universal} />
}
