import { Building2, Gamepad2, Glasses, Mic2, Music4, Radio, UtensilsCrossed, type LucideIcon } from 'lucide-react'

/**
 * THE industry registry — the one place that says what each kind of business is.
 *
 * Everything that used to restate "which industries exist" or "what is this one
 * called / which nav does it get" reads from here instead: the sidebar allowlists
 * (lib/nav/tenant-nav.ts), the signup/onboarding pickers, the admin forms, every
 * zod enum, the dashboard and public-site labels and icons, and the sample data a
 * new demo workspace is seeded with (lib/demo/sample-data.ts).
 *
 * ── Adding an industry ──────────────────────────────────────────────────────
 *
 *   1. add an entry below (TypeScript refuses to compile until every field is set),
 *   2. add the value to the `tenant_industry` enum in a migration
 *      (`alter type … add value`, in its own file — migrate.ts runs files in a
 *      transaction) and to `tenantIndustry` in db/schema.ts,
 *   3. add a pack to INDUSTRY_SAMPLE in lib/demo/sample-data.ts (also required by
 *      the compiler).
 *
 * scripts/test-industries.ts fails if the registry and the database enum drift.
 *
 * This file is deliberately import-safe from client components: it holds data and
 * lucide icon components only — no server-only code.
 */

export type IndustryTerms = {
  /** The bookable thing: "Station", "Table", "Studio"… (singular, plural). */
  resource: string
  resources: string
  /** What a customer reserves: "Session", "Reservation"… */
  booking: string
  bookings: string
}

export type IndustryConfig = {
  /** Display name used across the staff app and public site. */
  label: string
  /** Name in a picker where the generic bucket needs a friendlier word. */
  pickerLabel: string
  /** One line shown on the picker card and the onboarding review. */
  description: string
  icon: LucideIcon
  terms: IndustryTerms
  /** What the sidebar offers. Hiding an entry is presentation only — pages and actions re-check. */
  nav: {
    /** "Booking Management" is drawn as a dropdown for venues that run a floor or rooms. */
    bookingDropdown: boolean
    /** Table service: kitchen, take-order, reservations, takeaway, tips, void requests. */
    kitchen: boolean
    /** Timed walk-in sessions and counter orders (everything that is not table service). */
    walkinSessions: boolean
  }
  /** Named priced setups of one physical resource (M24). */
  studioSetups: boolean
  /** Headline modules, shown on the onboarding review and the demo banner. */
  highlights: string[]
}

export const INDUSTRY_CONFIG = {
  gaming_cafe: {
    label: 'Gaming Cafe',
    pickerLabel: 'Gaming cafe',
    description: 'Consoles, PCs and tables billed by the hour, with walk-ins and a snack counter.',
    icon: Gamepad2,
    terms: { resource: 'Station', resources: 'Stations', booking: 'Session', bookings: 'Sessions' },
    nav: { bookingDropdown: true, kitchen: false, walkinSessions: true },
    studioSetups: false,
    highlights: ['Timed sessions', 'Walk-ins & bookings', 'Counter orders', 'Memberships'],
  },
  restaurant: {
    label: 'Restaurant',
    pickerLabel: 'Restaurant',
    description: 'Table service with a kitchen display, reservations, takeaway and tips.',
    icon: UtensilsCrossed,
    terms: { resource: 'Table', resources: 'Tables', booking: 'Reservation', bookings: 'Reservations' },
    nav: { bookingDropdown: true, kitchen: true, walkinSessions: false },
    studioSetups: false,
    highlights: ['Table orders', 'Kitchen display', 'Reservations', 'Takeaway & delivery'],
  },
  recording_studio: {
    label: 'Recording Studio',
    pickerLabel: 'Recording studio',
    description: 'Rooms and sets booked by the hour, with priced setups and engineers.',
    icon: Mic2,
    terms: { resource: 'Studio', resources: 'Studios', booking: 'Booking', bookings: 'Bookings' },
    nav: { bookingDropdown: true, kitchen: false, walkinSessions: true },
    studioSetups: true,
    highlights: ['Room bookings', 'Priced setups', 'Advance payments', 'Customer records'],
  },
  podcast_studio: {
    label: 'Podcast Studio',
    pickerLabel: 'Podcast studio',
    description: 'Sound-treated rooms and set-ups for recording episodes, booked by the slot.',
    icon: Radio,
    terms: { resource: 'Studio', resources: 'Studios', booking: 'Booking', bookings: 'Bookings' },
    nav: { bookingDropdown: true, kitchen: false, walkinSessions: true },
    studioSetups: true,
    highlights: ['Room bookings', 'Priced setups', 'Advance payments', 'Customer records'],
  },
  dance_studio: {
    label: 'Dance Studio',
    pickerLabel: 'Dance studio',
    description: 'Halls and rooms for classes, rehearsals and events, booked by the slot.',
    icon: Music4,
    terms: { resource: 'Hall', resources: 'Halls', booking: 'Booking', bookings: 'Bookings' },
    nav: { bookingDropdown: true, kitchen: false, walkinSessions: true },
    studioSetups: true,
    highlights: ['Hall bookings', 'Events & classes', 'Memberships', 'Customer records'],
  },
  vr_centre: {
    label: 'VR Centre',
    pickerLabel: 'VR centre',
    description: 'Headsets and play areas sold by the session, with walk-ins and groups.',
    icon: Glasses,
    terms: { resource: 'Pod', resources: 'Pods', booking: 'Session', bookings: 'Sessions' },
    nav: { bookingDropdown: false, kitchen: false, walkinSessions: true },
    studioSetups: true,
    highlights: ['Timed sessions', 'Walk-ins & bookings', 'Counter orders', 'Customer records'],
  },
  other: {
    label: 'Business',
    pickerLabel: 'Something else',
    description: 'Any venue that takes bookings or sells by time — set it up your own way.',
    icon: Building2,
    terms: { resource: 'Resource', resources: 'Resources', booking: 'Booking', bookings: 'Bookings' },
    nav: { bookingDropdown: false, kitchen: false, walkinSessions: true },
    studioSetups: false,
    highlights: ['Bookings', 'Walk-ins', 'Counter orders', 'Customer records'],
  },
} as const satisfies Record<string, IndustryConfig>

export type TenantIndustry = keyof typeof INDUSTRY_CONFIG

/** Every industry, in registry order — the source for every zod enum and picker. */
export const INDUSTRY_VALUES = Object.keys(INDUSTRY_CONFIG) as [TenantIndustry, ...TenantIndustry[]]

export function isIndustry(value: unknown): value is TenantIndustry {
  return typeof value === 'string' && Object.hasOwn(INDUSTRY_CONFIG, value)
}

/** The config for a stored industry value; anything unrecognised reads as the generic bucket. */
export function industryConfig(industry: string | null | undefined): IndustryConfig {
  return isIndustry(industry) ? INDUSTRY_CONFIG[industry] : INDUSTRY_CONFIG.other
}

export function industryLabel(industry: string | null | undefined): string {
  return industryConfig(industry).label
}

export function industryIcon(industry: string | null | undefined): LucideIcon {
  return industryConfig(industry).icon
}

/** Industries matching a predicate on their config — how the nav allowlists are derived. */
export function industriesWhere(test: (c: IndustryConfig) => boolean): TenantIndustry[] {
  return INDUSTRY_VALUES.filter((i) => test(INDUSTRY_CONFIG[i]))
}

/** Value/label pairs for admin selects. */
export const INDUSTRY_OPTIONS: ReadonlyArray<readonly [TenantIndustry, string]> = INDUSTRY_VALUES.map(
  (v) => [v, v === 'other' ? 'Other' : INDUSTRY_CONFIG[v].label] as const,
)
