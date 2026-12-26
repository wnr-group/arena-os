import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { requireFeaturePage } from '@/lib/platform/entitlement-guard'
import { isManager } from '@/lib/auth/roles'
import { listMembershipPlans } from '@/lib/membership-plans/data'
import { MembershipPlansManager } from '@/components/settings/MembershipPlansManager'

export default async function MembershipPlansSettingsPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  await requireFeaturePage(ctx, 'module.memberships')
  // Presentation only — every mutation calls requireManager(), and
  // membership_plans_write is manager-only in RLS on top of that.
  if (!isManager(ctx.role)) redirect('/dashboard')

  const plans = await listMembershipPlans(ctx)

  return (
    <div className="px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Membership Plans"
        description={"Create the membership plans customers can buy — set the price, how long it lasts and the benefits it gives."}
      />
      <MembershipPlansManager
        currency={ctx.tenant.currency}
        plans={plans.map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          durationMonths: p.durationMonths,
          discountPercent: p.discountPercent,
          freeHours: p.freeHours,
          walletCredit: p.walletCredit,
          isActive: p.isActive,
        }))}
      />
    </div>
  )
}
