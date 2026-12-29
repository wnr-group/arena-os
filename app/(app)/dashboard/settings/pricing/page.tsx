import { redirect } from 'next/navigation'
import { getActiveContext } from '@/lib/tenant/context'
import { getEnabledNavModules } from '@/lib/nav/enabled-modules'
import { firstSectionTab } from '@/lib/nav/tenant-nav'
import { upgradeHref } from '@/lib/platform/features/registry'

/** Pricing & Offers is four independent features; open the first one this plan has. */
export default async function PricingIndexPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  const enabledModules = await getEnabledNavModules(ctx)
  const first = firstSectionTab('pricing', { role: ctx.role, industry: ctx.tenant.industry, enabledModules })
  redirect(first?.href ?? upgradeHref('pricing.tax_rates'))
}
