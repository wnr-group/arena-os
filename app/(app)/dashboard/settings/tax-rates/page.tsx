import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { listTaxRates } from '@/lib/tax-rates/data'
import { TaxRatesManager } from '@/components/settings/TaxRatesManager'

export default async function TaxRatesSettingsPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role)) redirect('/dashboard')

  const taxRates = await listTaxRates(ctx)

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Tax Rates"
        description="Set up the tax rates (like GST) that get added to your prices. Create a rate here, then choose it when you add a menu item or a resource type."
      />
      <TaxRatesManager
        taxRates={taxRates.map((t) => ({
          id: t.id,
          name: t.name,
          percent: t.percent,
          appliesTo: t.appliesTo,
          isActive: t.isActive,
        }))}
      />
    </div>
  )
}
