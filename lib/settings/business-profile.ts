/**
 * The tenant's business profile — legal identity for GST invoices.
 *
 * Takes a `tx` (like lib/billing/invoice.ts and lib/customers/service.ts) so
 * the billing transaction can read the invoice prefix without opening a second
 * connection, and so this is testable without a request context.
 *
 * lib/settings/business.ts is the ctx-taking reader on top of it.
 */
import { and, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { z } from 'zod'
import type * as schema from '@/db/schema'
import { branches, businessProfiles, taxRates, tenants } from '@/db/schema'
import { WEEKDAY_WEEKEND_KEY } from '@/lib/platform/features/registry'
import type { ServiceChargeConfig } from '@/lib/billing/pricing'
import {
  normalizeWhatsappGroupUrl,
  whatsappGroupFields,
  WHATSAPP_GROUP_ENABLED_MESSAGE,
} from './whatsapp-group'
import {
  normalizeGoogleReviewUrl,
  googleReviewFields,
  GOOGLE_REVIEW_ENABLED_MESSAGE,
} from './google-review'

type Db = NodePgDatabase<typeof schema>

export type BusinessProfile = typeof businessProfiles.$inferSelect

/**
 * Prefix used when a tenant has not configured one (and the column default).
 *
 * This is the ONLY place the string 'INV' appears in the codebase.
 */
export const DEFAULT_INVOICE_PREFIX = 'INV'

/**
 * A GST invoice number may not exceed 16 characters, and the format in
 * lib/billing/invoice.ts is `PREFIX/YYYY/NNNNNN` — 12 characters plus the
 * prefix. Mirrored by a CHECK constraint in migration 0012.
 */
export const MAX_INVOICE_PREFIX_LENGTH = 4

/** Trim to null so '' and '   ' never reach the database as empty strings. */
function blankToNull(v: string | null | undefined): string | null {
  const t = v?.trim()
  return t ? t : null
}

/** Build a zod schema for an optional, length-capped text field. */
const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} is too long.`).optional().nullable()

/** The longest city we store. Mirrored by the branches_city_length CHECK (0190). */
export const MAX_CITY_LENGTH = 60

/** Letters (any script), spaces, dots, hyphens and apostrophes — nothing else. */
const CITY_PATTERN = /^[\p{L}\p{M} .'’-]+$/u
export const CITY_MESSAGE = 'City can only have letters, spaces, dots, hyphens and apostrophes.'

/** Collapse runs of whitespace and trim; an empty result is null. */
export function cleanCity(v: string | null | undefined): string | null {
  const t = v?.replace(/\s+/g, ' ').trim()
  return t ? t : null
}

/** Why `city` cannot be saved, or null when it can (blank is fine — it is optional). */
export function cityError(city: string | null | undefined): string | null {
  const c = cleanCity(city)
  if (!c) return null
  if (Array.from(c).length > MAX_CITY_LENGTH) return `City must be ${MAX_CITY_LENGTH} characters or fewer.`
  if (!CITY_PATTERN.test(c)) return CITY_MESSAGE
  return null
}

/**
 * The save contract. GSTIN is deliberately loose — the project has no GSTIN
 * validator, and inventing one would reject legitimate edge cases (SEZ,
 * UIN-holders) for no benefit at this stage. Length only.
 */
export const businessProfileSchema = z.object({
  legalName: optionalText(200, 'Legal name'),
  gstin: optionalText(20, 'GSTIN'),
  address: optionalText(500, 'Address'),
  // Lives on the primary BRANCH, not in business_profiles (see upsertBusinessProfile).
  // `undefined` = "do not touch the stored city"; blank = clear it. Output is the
  // cleaned value (or null), so what is validated is exactly what is stored.
  city: z
    .string()
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : cleanCity(v)))
    .superRefine((v, ctx) => {
      const msg = cityError(v)
      if (msg) ctx.addIssue({ code: 'custom', message: msg })
    }),
  logoUrl: z
    .string()
    .trim()
    .max(2000, 'That logo URL is too long.')
    .url('Enter a valid logo URL.')
    .optional()
    .nullable()
    .or(z.literal('')),
  invoicePrefix: z
    .string()
    .trim()
    .min(1, 'An invoice prefix is required.')
    .max(
      MAX_INVOICE_PREFIX_LENGTH,
      `Keep the prefix to ${MAX_INVOICE_PREFIX_LENGTH} characters — a GST invoice number cannot exceed 16.`,
    ),
  placeOfSupply: optionalText(100, 'Place of supply'),
  // Service charge (migration 0090, M18 #3). 0 disables it — the column
  // default. serviceChargeTaxRateId ties the GST rate to one of the
  // tenant's OWN tax_rates (validated in upsertBusinessProfile below)
  // rather than a free-typed number; null means deliberately untaxed.
  serviceChargePercent: z.coerce
    .number()
    .min(0, 'Service charge cannot be negative.')
    .max(100, 'Service charge cannot exceed 100%.')
    .optional(),
  serviceChargeTaxRateId: z.string().uuid().optional().nullable(),
  ...whatsappGroupFields,
  ...googleReviewFields,
})
  /**
   * The one rule ABOUT the pair, which neither field can state alone: the
   * invite cannot be switched on with nothing to point at. Mirrored by
   * business_profiles_whatsapp_group_enabled in 0126 — this copy exists so the
   * owner gets a sentence instead of a constraint violation, exactly as
   * validateEventFields() does for the event CHECKs.
   */
  /** Same pair rule as WhatsApp: the prompt cannot be on with nothing to point at. */
  .refine((v) => !v.googleReviewEnabled || !!v.googleReviewUrl?.trim(), {
    path: ['googleReviewUrl'],
    message: GOOGLE_REVIEW_ENABLED_MESSAGE,
  })
  .refine((v) => !v.whatsappGroupEnabled || !!v.whatsappGroupUrl?.trim(), {
    path: ['whatsappGroupUrl'],
    message: WHATSAPP_GROUP_ENABLED_MESSAGE,
  })

export type BusinessProfileInput = z.infer<typeof businessProfileSchema>

/** The tenant's profile, or null when it has never been configured. */
export async function loadBusinessProfile(
  tx: Db,
  tenantId: string,
): Promise<BusinessProfile | null> {
  const [row] = await tx
    .select()
    .from(businessProfiles)
    .where(eq(businessProfiles.tenantId, tenantId))
    .limit(1)
  return row ?? null
}

/**
 * The city of the tenant's primary branch, or null. Every tenant has exactly one
 * primary branch today (provisionTenant) and there is no branch editor yet, so
 * this is where the owner's single "City" setting lives.
 */
export async function loadPrimaryBranchCity(tx: Db, tenantId: string): Promise<string | null> {
  const [row] = await tx
    .select({ city: branches.city })
    .from(branches)
    .where(and(eq(branches.tenantId, tenantId), eq(branches.isPrimary, true)))
    .limit(1)
  return row?.city ?? null
}

/** Weekend days when a tenant has no business_profiles row yet (M22 #2) —
 *  mirrors business_profiles.weekend_days' own DB default. */
export const DEFAULT_WEEKEND_DAYS = [0, 6]

/**
 * The weekday numbers (0=Sun...6=Sat) this tenant treats as weekend for
 * pricing (M22 #2) — read once per pricing call by priceBookingSlots
 * (lib/booking/service.ts) and startWalkinCore (lib/booking/walkin.ts), same
 * "read inside the billing/booking transaction" discipline as
 * loadInvoicePrefix below.
 */
export async function loadWeekendDays(tx: Db, tenantId: string): Promise<number[]> {
  // Plan feature `pricing.weekday_weekend`. This is the ONE place every pricing
  // path (public availability, booking, walk-ins, reschedule, the wizards) learns
  // which days are weekend, so a plan without the feature prices every day at the
  // weekday rate — exactly as before weekend pricing existed — and an empty list
  // is already how "no weekend days" is expressed. Stored rates and days are left
  // untouched, so they apply again as soon as the plan includes the feature.
  // Read on the owner connection: a public booking page has no staff session
  // that RLS would let see the subscription. `tenantId` is always the resolved
  // tenant of the request, never client input.
  // Imported lazily: this module is also reachable from client bundles, and the
  // guard is server-only.
  const { hasPublicEntitlement } = await import('@/lib/platform/entitlement-guard')
  if (!(await hasPublicEntitlement(tenantId, WEEKDAY_WEEKEND_KEY))) return []
  return loadStoredWeekendDays(tx, tenantId)
}

/** The configured weekend days regardless of plan — for the settings screen only. */
export async function loadStoredWeekendDays(tx: Db, tenantId: string): Promise<number[]> {
  const [row] = await tx
    .select({ weekendDays: businessProfiles.weekendDays })
    .from(businessProfiles)
    .where(eq(businessProfiles.tenantId, tenantId))
    .limit(1)
  return row?.weekendDays ?? DEFAULT_WEEKEND_DAYS
}

/**
 * The prefix invoice numbering should use, falling back to the default when the
 * tenant has not configured a profile. Read inside the billing transaction, so
 * a prefix change and an invoice raised at the same moment cannot interleave.
 */
export async function loadInvoicePrefix(tx: Db, tenantId: string): Promise<string> {
  const [row] = await tx
    .select({ prefix: businessProfiles.invoicePrefix })
    .from(businessProfiles)
    .where(eq(businessProfiles.tenantId, tenantId))
    .limit(1)
  const prefix = row?.prefix?.trim()
  return prefix ? prefix : DEFAULT_INVOICE_PREFIX
}

/**
 * Create or update the tenant's single profile.
 *
 * `tenant_id` is the primary key and the conflict target, so this can only ever
 * touch the caller's own row — and `created_at` is never in the update set, so
 * the original configuration date survives every edit.
 */
export async function upsertBusinessProfile(
  tx: Db,
  tenantId: string,
  input: BusinessProfileInput,
): Promise<BusinessProfile> {
  // The chosen tax rate must belong to THIS tenant — an id alone is not
  // security-enforcing, so re-check it here rather than trusting the
  // browser sent one of the tenant's own rows. A stale/foreign id is
  // refused outright (not silently cleared) so the owner notices.
  if (input.serviceChargeTaxRateId) {
    const [rate] = await tx
      .select({ id: taxRates.id })
      .from(taxRates)
      .where(and(eq(taxRates.id, input.serviceChargeTaxRateId), eq(taxRates.tenantId, tenantId)))
      .limit(1)
    if (!rate) throw new Error('That tax rate was not found.')
  }

  const whatsappUrl = normalizeWhatsappGroupUrl(input.whatsappGroupUrl)
  const googleUrl = normalizeGoogleReviewUrl(input.googleReviewUrl)
  const values = {
    legalName: blankToNull(input.legalName),
    gstin: blankToNull(input.gstin),
    address: blankToNull(input.address),
    logoUrl: blankToNull(input.logoUrl),
    invoicePrefix: input.invoicePrefix.trim(),
    placeOfSupply: blankToNull(input.placeOfSupply),
    serviceChargePercent: (input.serviceChargePercent ?? 0).toFixed(2),
    serviceChargeTaxRateId: input.serviceChargeTaxRateId ?? null,
    // Stored CANONICAL, never as typed: normalize drops the query and fragment,
    // so the value the confirmation page redirects to can carry nothing that
    // was not part of the invite. A link that does not validate is stored as
    // null rather than rejected here — the schema above has already refused it
    // for any caller that went through the action.
    whatsappGroupUrl: whatsappUrl,
    // `&& whatsappUrl !== null` is not belt-and-braces for the schema, it is
    // what makes the 0126 CHECK unfireable from this writer even if a future
    // caller skips the schema. The flag itself is REQUIRED on the input (see
    // whatsappGroupFields), so this cannot quietly default to off.
    whatsappGroupEnabled: input.whatsappGroupEnabled && whatsappUrl !== null,
    // Stored canonical, and enabled only alongside a real link — so the 0127
    // CHECK is unfireable from this writer even if a caller skips the schema.
    googleReviewUrl: googleUrl,
    googleReviewEnabled: input.googleReviewEnabled && googleUrl !== null,
  }

  const [row] = await tx
    .insert(businessProfiles)
    .values({ tenantId, ...values })
    .onConflictDoUpdate({ target: businessProfiles.tenantId, set: values })
    .returning()

  // The city is a branch attribute, saved in the same transaction as the rest of
  // the profile. Omitted (undefined) leaves it alone, so a caller that does not
  // know about the city can never wipe it; blank (null) clears it.
  if (input.city !== undefined) {
    await tx
      .update(branches)
      .set({ city: input.city })
      .where(and(eq(branches.tenantId, tenantId), eq(branches.isPrimary, true)))
  }

  return row
}

/**
 * The service-charge config a bill should use, resolved server-side inside
 * the billing transaction (never from the browser) — mirrors
 * loadInvoicePrefix's shape. The join is on BOTH tenant_id columns
 * matching, not just the FK id, so a stale/foreign
 * service_charge_tax_rate_id can never resolve to another tenant's rate —
 * it just falls back to "not taxable" rather than leaking anything.
 */
export async function loadServiceChargeConfig(tx: Db, tenantId: string): Promise<ServiceChargeConfig> {
  const [row] = await tx
    .select({
      industry: tenants.industry,
      percent: businessProfiles.serviceChargePercent,
      taxPercent: taxRates.percent,
    })
    .from(tenants)
    .leftJoin(businessProfiles, eq(businessProfiles.tenantId, tenants.id))
    .leftJoin(
      taxRates,
      and(eq(taxRates.id, businessProfiles.serviceChargeTaxRateId), eq(taxRates.tenantId, businessProfiles.tenantId)),
    )
    .where(eq(tenants.id, tenantId))
    .limit(1)

  // M18 is a restaurant-only epic — a service charge only ever applies for a
  // restaurant tenant, regardless of what business_profiles happens to hold
  // (e.g. a tenant that was once a restaurant and switched industries). This
  // is the ONE place that rule lives: every billing path (a normal invoice
  // AND a split) reads its config through here, so nothing else needs its
  // own industry check to stay correct.
  if (row?.industry !== 'restaurant') return { percent: 0, taxPercent: 0 }

  return { percent: Number(row?.percent ?? 0), taxPercent: Number(row?.taxPercent ?? 0) }
}
