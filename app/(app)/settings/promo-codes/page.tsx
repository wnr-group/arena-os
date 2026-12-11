import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { listPromoCodes } from '@/lib/promo-codes/data'
import { PromoCodesManager } from '@/components/settings/PromoCodesManager'

export default async function PromoCodesSettingsPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  // Presentation only — every mutation calls requireManager(), and promo_write
  // is manager-only in RLS on top of that.
  if (!isManager(ctx.role)) redirect('/dashboard')

  const promos = await listPromoCodes(ctx)

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Promo Codes"
        description="Create discount codes that your staff can enter at billing to give a customer a discount."
      />
      <PromoCodesManager
        currency={ctx.tenant.currency}
        promos={promos.map((p) => ({
          id: p.id,
          code: p.code,
          discountType: p.discountType,
          discountValue: p.discountValue,
          validFrom: p.validFrom.toISOString(),
          validUntil: p.validUntil.toISOString(),
          maxUses: p.maxUses,
          uses: p.uses,
          isActive: p.isActive,
        }))}
      />
    </div>
  )
}
