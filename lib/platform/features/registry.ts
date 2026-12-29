/**
 * THE feature catalogue — the only place that says which gateable modules and
 * limits exist, what they are called, and how they relate.
 *
 * Everything that needs to talk about a plan feature reads this file: the
 * plan editor, the plan preview, the tenant's "what's in my plan" panel, the
 * upgrade page, the public pricing cards, the nav and the server-side
 * validation of what an admin may save.
 *
 * ── What it is NOT ──────────────────────────────────────────────────────────
 * It does not decide what a tenant can do. That is the database
 * (plan_entitlements, universal_entitlements) read by
 * lib/platform/entitlements.ts, and enforced by entitlement-guard.ts. The
 * registry is the vocabulary: the keys are the same strings the guard checks,
 * so adding a gate to a page or action means adding its key here — nothing else
 * has to be kept in sync.
 *
 * Pure data, no `server-only`, so scripts and client components can import it.
 *
 * ── Not in the catalogue, on purpose ────────────────────────────────────────
 * Four sidebar entries no plan can switch off: Overview (the landing page),
 * Business Profile, Billing (a business must always be able to see its plan
 * and upgrade) and My Payslips (an employee's own record).
 */

import { OVERVIEW_PRESETS, OVERVIEW_WIDGETS } from '@/lib/dashboard/widgets'

export type FeatureModuleId =
  | 'dashboard'
  | 'booking'
  | 'team'
  | 'kitchen'
  | 'billing'
  | 'website'
  | 'configuration'

export type FeatureModule = {
  id: FeatureModuleId
  label: string
  description: string
}

/**
 * The modules ARE the dashboard sidebar's sections, with the same names, so a
 * Super Admin picking features for a plan sees the structure the customer will
 * see. lib/nav/tenant-nav.ts keeps the group ids; scripts/test-tenant-nav.ts
 * fails if a sidebar entry's `module` is missing here.
 */
export const FEATURE_MODULES: readonly FeatureModule[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'Customers, reports and the money side of the business.' },
  { id: 'booking', label: 'Booking Management', description: 'Bookings, live sessions, resources and check-in.' },
  { id: 'team', label: 'Employee Management', description: 'Staff, attendance, rosters, tasks and payroll.' },
  { id: 'kitchen', label: 'Kitchen Management', description: 'Menu, orders, tables, kitchen screens and printing.' },
  { id: 'billing', label: 'Billing Management', description: 'Counter orders and stock.' },
  { id: 'website', label: 'Website Management', description: 'The venue’s own booking website.' },
  { id: 'configuration', label: 'Configuration', description: 'Pricing, hours, memberships, events, payments and messaging.' },
]

/** Weekday / weekend pricing: the feature the weekend rate and weekend-day settings need. */
export const WEEKDAY_WEEKEND_KEY = 'pricing.weekday_weekend'

export type FeatureGroupId = 'overview' | 'customers' | 'reports' | 'pricing'

/**
 * A parent heading for related features. It is NOT an entitlement: it grants
 * nothing and has no key, so there is no all-or-nothing switch to fall out of
 * step with its children. Add a feature to a group with `group: '<id>'`.
 */
export const FEATURE_GROUPS: readonly {
  id: FeatureGroupId
  label: string
  description: string
  /** Ready-made selections for the editor. Starting points only: they store nothing. */
  presets?: readonly { id: string; label: string; description: string; keys: readonly string[] }[]
}[] = [
  { id: 'overview', label: 'Dashboard overview', description: 'Each widget is its own feature. Pick a preset as a starting point, then add or remove any widget.', presets: OVERVIEW_PRESETS },
  { id: 'pricing', label: 'Pricing', description: 'What the business can set up to price its bookings.' },
  { id: 'customers', label: 'Customer Management', description: 'Each level is its own feature; include any combination (CRM needs the customer list).' },
  { id: 'reports', label: 'Reports', description: 'Each report is its own feature; include any combination.' },
]

export type FeatureDef = {
  /** The entitlement key the guard checks. Never shown to an administrator. */
  key: string
  label: string
  /** One plain sentence: what the business can do with it. */
  description: string
  module: FeatureModuleId
  /** Another key that must also be effective for this one to work. */
  requires?: string[]
  /**
   * A parent category inside the module (see FEATURE_GROUPS): the children are
   * independent entitlements, the group is only how the editor lays them out.
   */
  group?: FeatureGroupId
  /** Label under its group, where the group heading already says what it is ("Profit & loss"). */
  shortLabel?: string
  /**
   * Not a sidebar entry of its own: a capability inside another page (the
   * kitchen screens, printing, floor sections, the waitlist). Everything else
   * here corresponds to exactly one sidebar entry.
   */
  inPage?: boolean
}

export const FEATURES: readonly FeatureDef[] = [
  // ── Dashboard overview: one feature per widget, derived from the widget catalogue ──
  ...OVERVIEW_WIDGETS.map(
    (w): FeatureDef => ({
      key: w.key,
      // Prefixed so it reads on its own in flat lists (billing, comparison, plan preview), where
      // "Bookings" would otherwise be two different features; the editor group shows the short name.
      label: `Overview: ${w.label}`,
      shortLabel: w.label,
      description: w.description,
      module: 'dashboard',
      group: 'overview',
      // The reports whose figures the widget shows: enforced by the editor and the server.
      ...('requires' in w ? { requires: [...w.requires] } : {}),
      inPage: true,
    }),
  ),

  // ── Dashboard ─────────────────────────────────────────────────────────────
  // Customer Management is three separate features (migration 0204).
  { key: 'customers.basic_list', label: 'Customer list', shortLabel: 'Basic list', description: 'See and search customers, add one, and open a basic profile (name and contact).', module: 'dashboard', group: 'customers' },
  { key: 'customers.crm', label: 'Customer CRM', shortLabel: 'Full CRM', description: 'Full profiles: details, booking and wallet history, spending, notes and tags.', module: 'dashboard', group: 'customers', requires: ['customers.basic_list'], inPage: true },
  { key: 'customers.loyalty', label: 'Customer loyalty', shortLabel: 'Loyalty', description: 'The points programme: settings, earning and redeeming on bills, and each customer’s points history.', module: 'dashboard', group: 'customers' },
  { key: 'module.expenses', label: 'Expenses', description: 'Record expenses, track vendors and categories.', module: 'dashboard' },
  { key: 'module.other_income', label: 'Other income', description: 'Record income that is not a sale, such as rent received or interest.', module: 'dashboard' },

  // Reports: one feature per report (REPORT_PAGES in lib/reports/catalogue.ts maps each to its page).
  { key: 'reports.revenue_bookings', label: 'Revenue & bookings report', shortLabel: 'Revenue & bookings', description: 'Revenue, bookings, occupancy and peak hours.', module: 'dashboard', group: 'reports', inPage: true },
  { key: 'reports.food_memberships', label: 'Food & memberships report', shortLabel: 'Food & memberships', description: 'Food and membership sales.', module: 'dashboard', group: 'reports', inPage: true },
  { key: 'reports.restaurant', label: 'Restaurant report', shortLabel: 'Restaurant', description: 'Tables, covers, voids and food cost for restaurants.', module: 'dashboard', group: 'reports', inPage: true },
  { key: 'reports.profit_loss', label: 'Profit & loss report', shortLabel: 'Profit & loss', description: 'Revenue, other income, expenses and payroll in one statement.', module: 'dashboard', group: 'reports', inPage: true },
  { key: 'reports.employees', label: 'Employees report', shortLabel: 'Employees', description: 'Hours and performance for each team member.', module: 'dashboard', group: 'reports', inPage: true },
  { key: 'reports.payroll_cost', label: 'Payroll cost report', shortLabel: 'Payroll cost', description: 'The wage bill by period, from posted payslips.', module: 'dashboard', group: 'reports', inPage: true },
  { key: 'reports.events', label: 'Events report', shortLabel: 'Events', description: 'Registrations and revenue for events.', module: 'dashboard', group: 'reports', inPage: true },

  // ── Booking Management ────────────────────────────────────────────────────
  { key: 'module.bookings', label: 'Bookings', description: 'Create and manage bookings, walk-ins and the booking calendar.', module: 'booking' },
  { key: 'module.sessions', label: 'Sessions', description: 'Run live sessions: start, extend and close timed play or studio time.', module: 'booking' },
  { key: 'module.resources', label: 'Resources', description: 'Set up rooms, tables, consoles and stations that customers can book.', module: 'booking' },
  { key: 'module.checkin_scan', label: 'Check-in scan', description: 'Scan a customer’s booking code to check them in.', module: 'booking' },

  // ── Employee Management ───────────────────────────────────────────────────
  { key: 'module.staff', label: 'Staff', description: 'Invite team members and manage their roles.', module: 'team' },
  { key: 'module.attendance', label: 'Attendance', description: 'Clock-in and clock-out records for the team.', module: 'team' },
  { key: 'module.roster', label: 'Roster', description: 'Plan weekly shifts and repeating assignments for staff.', module: 'team' },
  { key: 'module.tasks', label: 'Tasks', description: 'Assign and track tasks for the team.', module: 'team' },
  { key: 'module.performance', label: 'Performance', description: 'See how each team member is doing.', module: 'team' },
  { key: 'module.payroll', label: 'Payroll', description: 'Salary structures, advances, payroll runs and payslips.', module: 'team' },

  // ── Kitchen Management ────────────────────────────────────────────────────
  { key: 'module.menu', label: 'Menu', description: 'Food and drink categories, items and modifiers.', module: 'kitchen' },
  { key: 'module.kitchen', label: 'Kitchen orders', description: 'The live kitchen ticket board.', module: 'kitchen' },
  { key: 'module.incoming_orders', label: 'Incoming orders', description: 'Accept and track orders placed online.', module: 'kitchen' },
  { key: 'module.take_order', label: 'Take order', description: 'Take orders at a table from the floor view.', module: 'kitchen' },
  { key: 'module.table_reservations', label: 'Table reservations', description: 'Take table reservations online and from the front desk.', module: 'kitchen' },
  { key: 'module.takeaway_delivery', label: 'Takeaway & delivery', description: 'Accept and track takeaway and delivery orders.', module: 'kitchen' },
  { key: 'module.tips', label: 'Tip payouts', description: 'Collect tips on bills and pay them out to staff.', module: 'kitchen' },
  { key: 'module.void_requests', label: 'Void & comp requests', description: 'Review requests to void or comp items on a bill.', module: 'kitchen' },
  { key: 'module.kitchen_display', label: 'Kitchen display & stations', description: 'Send tickets to kitchen screens and split work across stations.', module: 'kitchen', inPage: true },
  { key: 'module.printing', label: 'Kitchen & bill printing', description: 'Print kitchen tickets and bills on connected printers.', module: 'kitchen', inPage: true },
  { key: 'module.floor_sections', label: 'Floor sections', description: 'Divide the floor into sections and assign them to staff.', module: 'kitchen', inPage: true },
  { key: 'module.waitlist', label: 'Walk-in waitlist', description: 'Queue walk-in parties and seat them as tables free up.', module: 'kitchen', requires: ['module.table_reservations'], inPage: true },

  // ── Billing Management ────────────────────────────────────────────────────
  { key: 'module.counter_orders', label: 'Counter order', description: 'Ring up food and drinks at the counter without a table or booking.', module: 'billing' },
  { key: 'module.inventory', label: 'Inventory', description: 'Track ingredients and supplies, stock counts and food cost.', module: 'billing' },

  // ── Website Management ────────────────────────────────────────────────────
  { key: 'module.website', label: 'Website', description: 'Design and publish the venue’s own booking website.', module: 'website' },
  // Lives on Business Profile (always on), so it is an in-page capability, not a sidebar entry.
  { key: 'module.google_reviews', label: 'Google Reviews', description: 'Connect the venue’s Google Business Profile and show its reviews on the website.', module: 'website', inPage: true },

  // ── Configuration ─────────────────────────────────────────────────────────
  // Pricing & Offers is four separate features (migration 0203), each its own tab.
  { key: 'pricing.tax_rates', label: 'Tax rates', description: 'Set up the tax rates charged on bookings, food and add-ons.', module: 'configuration', group: 'pricing' },
  { key: 'pricing.happy_hours', label: 'Happy hours', description: 'Discount the hourly rate during chosen days and times.', module: 'configuration', group: 'pricing' },
  { key: 'pricing.promo_codes', label: 'Promo codes', description: 'Create discount codes customers can apply to a booking.', module: 'configuration', group: 'pricing' },
  { key: WEEKDAY_WEEKEND_KEY, label: 'Weekday / weekend pricing', shortLabel: 'Weekday / weekend pricing', description: 'Charge a different hourly rate on weekends, on the days the business chooses.', module: 'configuration', group: 'pricing', inPage: true },
  { key: 'module.working_hours', label: 'Working hours', description: 'Opening hours and holidays.', module: 'configuration' },
  { key: 'module.memberships', label: 'Memberships', description: 'Sell membership plans with benefits to regular customers.', module: 'configuration' },
  { key: 'module.events', label: 'Events', description: 'Create events, take registrations and run brackets.', module: 'configuration' },
  { key: 'module.payments_setup', label: 'Payments', description: 'Connect the venue’s own payment gateway for online payments.', module: 'configuration' },
  { key: 'module.messaging', label: 'Messaging', description: 'Booking confirmations and reminders by SMS and WhatsApp.', module: 'configuration' },
]

export type LimitDef = {
  key: string
  label: string
  description: string
  /** Singular/plural noun for "Up to 5 staff accounts". */
  noun: { one: string; many: string }
}

export const LIMITS: readonly LimitDef[] = [
  {
    key: 'max_branches',
    label: 'Branches',
    description: 'How many locations the business can run.',
    noun: { one: 'branch', many: 'branches' },
  },
  {
    key: 'max_staff',
    label: 'Staff accounts',
    description: 'How many team members can have a login.',
    noun: { one: 'staff account', many: 'staff accounts' },
  },
  {
    key: 'max_resources',
    label: 'Bookable resources',
    description: 'How many rooms, tables, consoles or stations can be booked.',
    noun: { one: 'bookable resource', many: 'bookable resources' },
  },
]

/**
 * Keys that old plan rows still carry but nothing reads any more. They are
 * left in the database on purpose (see migration 0201) and must not surface as
 * "unknown feature" rows in billing or pricing.
 */
export const RETIRED_FEATURE_KEYS: ReadonlySet<string> = new Set(['module.reports', 'module.pricing_offers', 'module.customers', 'pricing.loyalty'])

/** Where a refused page sends the user: the "not in your plan" screen. */
export const UPGRADE_PATH = '/dashboard/upgrade'
export const upgradeHref = (key: string): string => `${UPGRADE_PATH}?feature=${encodeURIComponent(key)}`

// ── lookups ──────────────────────────────────────────────────────────────────

const FEATURE_BY_KEY = new Map(FEATURES.map((f) => [f.key, f]))
const LIMIT_BY_KEY = new Map(LIMITS.map((l) => [l.key, l]))
const MODULE_BY_ID = new Map(FEATURE_MODULES.map((m) => [m.id, m]))

export const FEATURE_KEYS: readonly string[] = FEATURES.map((f) => f.key)
export const LIMIT_KEYS: readonly string[] = LIMITS.map((l) => l.key)

export const getFeature = (key: string): FeatureDef | undefined => FEATURE_BY_KEY.get(key)
export const getLimit = (key: string): LimitDef | undefined => LIMIT_BY_KEY.get(key)
export const getFeatureModule = (id: FeatureModuleId): FeatureModule | undefined =>
  MODULE_BY_ID.get(id)
/** A group's children, in catalogue order. */
export const featuresInGroup = (id: FeatureGroupId): FeatureDef[] => FEATURES.filter((f) => f.group === id)

export const isFeatureKey = (key: string): boolean => FEATURE_BY_KEY.has(key)
export const isLimitKey = (key: string): boolean => LIMIT_BY_KEY.has(key)

/**
 * A label for ANY key, including one an operator invented in the database that
 * this build has never heard of: it still reads as a sentence, never as
 * `module.something`.
 */
export function featureLabel(key: string): string {
  const known = FEATURE_BY_KEY.get(key) ?? LIMIT_BY_KEY.get(key)
  if (known) return known.label
  const tail = key.replace(/^(module|feature)\./, '').replace(/[_.]/g, ' ').trim()
  return tail.charAt(0).toUpperCase() + tail.slice(1)
}

/** Features grouped by module, in catalogue order. Modules with no features are omitted. */
export function featuresByModule(): { module: FeatureModule; features: FeatureDef[] }[] {
  return FEATURE_MODULES.map((module) => ({
    module,
    features: FEATURES.filter((f) => f.module === module.id),
  })).filter((g) => g.features.length > 0)
}

/** "Unlimited staff accounts" / "Up to 5 staff accounts" / null when the plan says nothing. */
export function limitSentence(key: string, value: unknown): string | null {
  const def = LIMIT_BY_KEY.get(key)
  if (!def) return null
  if (value === null) return `Unlimited ${def.noun.many}`
  if (typeof value !== 'number') return null
  return `Up to ${value} ${value === 1 ? def.noun.one : def.noun.many}`
}

/**
 * Keys that are required by `key`, transitively, in the order they must be
 * switched on. Cycle-safe.
 */
export function requiredKeys(key: string): string[] {
  const out: string[] = []
  const seen = new Set<string>([key])
  const walk = (k: string) => {
    for (const r of FEATURE_BY_KEY.get(k)?.requires ?? []) {
      if (seen.has(r)) continue
      seen.add(r)
      walk(r)
      out.push(r)
    }
  }
  walk(key)
  return out
}

/** Keys in `effective` whose prerequisite is not itself effective. */
export function unmetDependencies(
  effective: ReadonlySet<string>,
): { key: string; missing: string[] }[] {
  const problems: { key: string; missing: string[] }[] = []
  for (const key of effective) {
    const missing = requiredKeys(key).filter((r) => !effective.has(r))
    if (missing.length > 0) problems.push({ key, missing })
  }
  return problems
}
