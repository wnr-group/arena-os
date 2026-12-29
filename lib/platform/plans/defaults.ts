/**
 * The platform plan catalogue a fresh install starts with (M16).
 *
 * SEED DATA, not business logic. Exactly the same role DEFAULT_EXPENSE_CATEGORIES
 * plays for expenses: these become ordinary rows in `plans` / `plan_entitlements`
 * that the operator renames, reprices, retires or adds keys to from the platform
 * admin UI. Nothing in the application may import this to decide what a tenant
 * can do — `getEntitlements()` reads the DATABASE and returns whatever keys it
 * finds there. If this file and the database ever disagree, the database wins.
 *
 * Deliberately a bare constant in its own module, with no `server-only` and no
 * database import: scripts/seed-demo.ts is a standalone script that must not
 * pull in app modules that open a pool on import, and both it and the app need
 * to name the same starting catalogue.
 *
 * ── About the numbers ───────────────────────────────────────────────────────
 * The project defines no pricing anywhere, so these are invented starting
 * points for local development, not a commercial decision — expect the operator
 * to overwrite every one of them. What they DO establish is the shape:
 *
 *   * a limit is a number, and `null` means UNLIMITED (not zero, which would
 *     mean "none allowed");
 *   * a module flag is a boolean;
 *   * every plan carries the SAME key set, so a missing key always means "this
 *     plan predates that entitlement", never "unlimited by accident".
 *
 * `module.events` is present and false on the lower tiers even though M15
 * Tournaments & Events does not exist yet. That is intentional: the flag is how
 * the module will be sold when it lands, and carrying it now means the reader
 * and the admin UI are exercised against a false-valued module from day one.
 */

import { OVERVIEW_WIDGET_KEYS } from '../../dashboard/widgets'

/** number → a limit · null → unlimited · boolean → a module switch. */
export type EntitlementSeedValue = number | boolean | null

export type PlanSeed = {
  name: string
  monthlyPrice: string
  annualPrice: string
  entitlements: Record<string, EntitlementSeedValue>
}

/**
 * The keys this catalogue ships with. Exported for the seed and for the admin
 * UI's "add entitlement" suggestions — NEVER as an allow-list. `key` in the
 * database is free text (shape-checked only), so the operator can add a key
 * this file has never heard of and the reader will return it.
 */
export const KNOWN_ENTITLEMENT_KEYS = [
  'max_branches',
  'max_staff',
  'max_resources',
  'module.payroll',
  'module.expenses',
  'module.events',
  'module.kitchen_display',
  'module.printing',
  'module.table_reservations',
  'module.waitlist',
  'module.floor_sections',
  'module.inventory',
  'module.tips',
  'module.takeaway_delivery',
  'module.counter_orders',
] as const


/**
 * Sidebar pages that became selectable per plan (migration 0191). The entry
 * plan carries them; higher tiers inherit them, so only Starter lists them.
 */
const ENTRY_SIDEBAR_MODULES = [
  'customers.basic_list', 'customers.crm', 'customers.loyalty', 'module.bookings', 'module.sessions', 'module.resources',
  'module.checkin_scan', 'module.staff', 'module.attendance', 'module.roster', 'module.tasks',
  'module.performance', 'module.menu', 'module.kitchen', 'module.incoming_orders', 'module.take_order',
  'module.void_requests', 'pricing.tax_rates', 'pricing.happy_hours', 'pricing.promo_codes', 'module.working_hours', 'module.payments_setup',
  'module.website', 'module.messaging', 'module.memberships', 'module.google_reviews',
  // One feature per report, and Other income apart from Expenses (migration 0201).
  'reports.revenue_bookings', 'reports.food_memberships', 'reports.restaurant', 'reports.profit_loss',
  'reports.employees', 'reports.payroll_cost',
  // Weekday / weekend pricing (migration 0202): on wherever it was available before.
  'pricing.weekday_weekend',
  // Every dashboard widget (migration 0205).
  ...OVERVIEW_WIDGET_KEYS,
] as const

export const DEFAULT_PLANS: readonly PlanSeed[] = [
  {
    name: 'Starter',
    monthlyPrice: '2999.00',
    annualPrice: '29990.00',
    entitlements: {
      max_branches: 1,
      max_staff: 5,
      max_resources: 10,
      'module.payroll': false,
      'module.expenses': false,
      'module.other_income': false,
      'module.events': false,
      'reports.events': false,
      'module.kitchen_display': false,
      'module.printing': false,
      'module.table_reservations': false,
      'module.waitlist': false,
      'module.floor_sections': false,
      'module.inventory': false,
      'module.tips': false,
      'module.takeaway_delivery': false,
      'module.counter_orders': true,
      ...Object.fromEntries(ENTRY_SIDEBAR_MODULES.map((k) => [k, true])),
    },
  },
  {
    name: 'Pro',
    monthlyPrice: '7999.00',
    annualPrice: '79990.00',
    entitlements: {
      // Pro is the tier we hand our first clients: every module on, every limit
      // unlimited (null, not a sentinel — same convention as Enterprise below).
      max_branches: null,
      max_staff: null,
      max_resources: null,
      'module.payroll': true,
      'module.expenses': true,
      'module.other_income': true,
      'module.events': true,
      'reports.events': true,
      'module.kitchen_display': true,
      'module.printing': true,
      'module.table_reservations': true,
      'module.waitlist': true,
      'module.floor_sections': true,
      'module.inventory': true,
      'module.tips': true,
      'module.takeaway_delivery': true,
      'module.counter_orders': true,
    },
  },
  {
    name: 'Enterprise',
    monthlyPrice: '19999.00',
    annualPrice: '199990.00',
    entitlements: {
      // null, not a large number: "unlimited" is a distinct fact and the reader
      // hands it through as null rather than a sentinel a caller could compare
      // against by mistake.
      max_branches: null,
      max_staff: null,
      max_resources: null,
      'module.payroll': true,
      'module.expenses': true,
      'module.other_income': true,
      'module.events': true,
      'reports.events': true,
      'module.kitchen_display': true,
      'module.printing': true,
      'module.table_reservations': true,
      'module.waitlist': true,
      'module.floor_sections': true,
      'module.inventory': true,
      'module.tips': true,
      'module.takeaway_delivery': true,
      'module.counter_orders': true,
    },
  },
] as const
