import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Star } from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isOwner } from '@/lib/auth/roles'
import { getBusinessProfile, getPrimaryBranchCity } from '@/lib/settings/business'
import { DEFAULT_INVOICE_PREFIX } from '@/lib/settings/business-profile'
import { listTaxRates } from '@/lib/tax-rates/data'
import { BusinessProfileForm, Section } from '@/components/settings/BusinessProfileForm'
import { GoogleBusinessForm } from '@/components/settings/GoogleBusinessForm'
import { getGoogleConnectionStatus } from '@/lib/reviews/google-credentials'
import { hasEntitlement } from '@/lib/platform/entitlement-guard'
import { upgradeHref } from '@/lib/platform/features/registry'

// "Sync now" (lib/actions/google-business.ts) runs as a server action on this
// route, so this is its time limit; the fetcher caps itself below it.
export const maxDuration = 60

export default async function BusinessSettingsPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  // Presentation only — saveBusinessProfile() calls requireOwner() itself, and
  // the business_write RLS policy is owner-only on top of that.
  if (!isOwner(ctx.role)) redirect('/dashboard')

  // M18's service charge is restaurant-only (see
  // lib/settings/business-profile.ts's loadServiceChargeConfig, the actual
  // enforcement point) — not fetching tax rates for a non-restaurant tenant
  // is just avoiding a pointless query, the form itself hides the section.
  const isRestaurant = ctx.tenant.industry === 'restaurant'
  const [profile, city, taxRates] = await Promise.all([
    getBusinessProfile(ctx),
    getPrimaryBranchCity(ctx),
    isRestaurant ? listTaxRates(ctx) : Promise.resolve([]),
  ])
  // Never carries the client secret or refresh token — see the status type.
  // Business Profile itself is always on; only the Google Reviews section is a plan feature.
  const googleReviewsIncluded = await hasEntitlement(ctx, 'module.google_reviews')
  const googleConnection = googleReviewsIncluded ? await getGoogleConnectionStatus(ctx.tenant.id) : null

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="Business profile"
        description={"Your legal business details, printed on every GST invoice. Only the owner can change them."}
      />
      <BusinessProfileForm
        initial={{
          legalName: profile?.legalName ?? '',
          gstin: profile?.gstin ?? '',
          address: profile?.address ?? '',
          city: city ?? '',
          logoUrl: profile?.logoUrl ?? '',
          invoicePrefix: profile?.invoicePrefix ?? DEFAULT_INVOICE_PREFIX,
          placeOfSupply: profile?.placeOfSupply ?? '',
          serviceChargePercent: profile?.serviceChargePercent ?? '0',
          serviceChargeTaxRateId: profile?.serviceChargeTaxRateId ?? '',
          whatsappGroupUrl: profile?.whatsappGroupUrl ?? '',
          whatsappGroupEnabled: profile?.whatsappGroupEnabled ?? false,
          googleReviewUrl: profile?.googleReviewUrl ?? '',
          googleReviewEnabled: profile?.googleReviewEnabled ?? false,
        }}
        tenantName={ctx.tenant.name}
        configured={profile !== null}
        taxRates={taxRates.map((t) => ({ id: t.id, name: t.name, percent: t.percent }))}
        isRestaurant={isRestaurant}
      />

      {googleReviewsIncluded ? (
        <GoogleBusinessForm
          timeZone={ctx.tenant.timezone}
          status={
            googleConnection
              ? {
                  accountId: googleConnection.accountId,
                  locationId: googleConnection.locationId,
                  clientId: googleConnection.clientId,
                  authorised: googleConnection.authorised,
                  connectedAt: googleConnection.connectedAt.toISOString(),
                  lastSyncedAt: googleConnection.lastSyncedAt?.toISOString() ?? null,
                  lastSyncError: googleConnection.lastSyncError,
                }
              : null
          }
        />
      ) : (
        <Section
          icon={<Star className="size-5" />}
          title="Google Reviews"
          description="Show your Google reviews on your website."
        >
          <p className="text-sm text-muted-foreground">
            Google Reviews is not included in your plan.{' '}
            <Link href={upgradeHref('module.google_reviews')} className="font-medium text-primary underline">
              See plans
            </Link>
          </p>
        </Section>
      )}
    </div>
  )
}
