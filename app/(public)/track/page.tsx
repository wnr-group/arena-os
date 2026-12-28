import { notFound } from 'next/navigation'
import { currentTenantSlug } from '@/lib/tenant/context'
import { getPublicTenantBySlug } from '@/lib/tenant/public'
import { getPublicBranch } from '@/lib/booking/public-availability'
import { getPublicMenu } from '@/lib/menu/public'
import { getPublishedBranding } from '@/lib/website/public'
import { accentColorStyle } from '@/lib/website/color'
import { SitePageShell } from '@/components/public-booking/SitePageShell'
import { PublicFooter } from '@/components/public-booking/PublicFooter'
import { MyBookingsClient } from '@/components/public-booking/MyBookingsClient'
import { industryIcon, industryLabel as labelForIndustry } from '@/lib/industries/config'

/**
 * "My Booking" — the site header's phone-lookup hub (M14 #7, v2 follow-up,
 * extended to also surface device bookings). Reached from PublicNavbar's
 * "My Booking" button. See MyBookingsClient and lookupMyBookings for what
 * this deliberately does and doesn't reveal.
 */
export default async function MyBookingsPage() {
  const slug = await currentTenantSlug()
  if (!slug) notFound()
  const tenant = await getPublicTenantBySlug(slug)
  if (!tenant) notFound()

  const branch = await getPublicBranch(tenant.id)
  const branding = await getPublishedBranding(tenant.id)
  const hasMenu = (await getPublicMenu(tenant.id)).some((c) => c.items.length > 0)

  const industryLabel = labelForIndustry(tenant.industry)
  const Icon = industryIcon(tenant.industry)

  return (
    <div className="flex min-h-screen flex-col" style={accentColorStyle(branding.accentColor)}>
      <SitePageShell tenantName={tenant.name} icon={<Icon size={18} />} logoUrl={branding.logoUrl} hasMenu={hasMenu}>
        <main className="flex-1 bg-gradient-to-b from-accent/60 via-background to-background">
          <MyBookingsClient timezone={tenant.timezone} />
        </main>

        <PublicFooter
          tenantName={tenant.name}
          industryLabel={industryLabel}
          icon={Icon}
          address={branch?.address ?? null}
          phone={branch?.phone ?? null}
        />
      </SitePageShell>
    </div>
  )
}
