import { getCurrentUser } from '@/lib/auth/session'
import { listAddonPlanChoices, listAdminAddons } from '@/lib/platform/plans/addons'
import { AddonsManager } from '@/components/platform/plans/AddonsManager'

export default async function AddonsPage() {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const [addons, plans] = await Promise.all([listAdminAddons(), listAddonPlanChoices()])
  return <AddonsManager addons={addons} plans={plans} />
}
