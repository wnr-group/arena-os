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
 * The four plans, cheapest first: Lite, Starter, Growth, Pro. Tiers are
 * cumulative (a plan receives everything the plans below it grant), so each
 * list below holds only what that plan ADDS. Every plan still carries the same
 * key set (false where it does not add), so a missing key never means
 * "unlimited by accident".
 */
const LITE_MODULES = [
  'module.bookings', 'module.sessions', 'module.resources', 'module.checkin_scan',
  'customers.basic_list', 'module.working_hours', 'module.payments_setup', 'pricing.tax_rates',
  'reports.revenue_bookings',
  'dashboard.kpi_today', 'dashboard.attention', 'dashboard.right_now',
  'dashboard.kpi_revenue', 'dashboard.kpi_bookings', 'dashboard.kpi_occupancy',
] as const

const STARTER_MODULES = [
  'customers.crm', 'customers.loyalty', 'module.staff', 'module.attendance', 'module.roster',
  'module.tasks', 'module.performance', 'module.menu', 'module.kitchen', 'module.incoming_orders',
  'module.take_order', 'module.void_requests', 'module.counter_orders',
  'pricing.happy_hours', 'pricing.promo_codes', 'pricing.weekday_weekend',
  'module.website', 'module.messaging', 'module.memberships', 'module.google_reviews',
  'reports.food_memberships', 'reports.restaurant', 'reports.employees',
  'dashboard.team_today',
] as const

const GROWTH_MODULES = [
  'module.payroll', 'module.expenses', 'module.other_income', 'reports.profit_loss', 'reports.payroll_cost',
  'module.kitchen_display', 'module.printing', 'module.table_reservations', 'module.floor_sections',
  'module.waitlist', 'module.takeaway_delivery',
  'dashboard.trend', 'dashboard.revenue_split', 'dashboard.kpi_net',
] as const

const PRO_MODULES = [
  'module.events', 'reports.events', 'module.inventory', 'module.tips',
  'dashboard.peak_hours', 'dashboard.top_resources',
] as const

const ALL_MODULES: readonly string[] = [...LITE_MODULES, ...STARTER_MODULES, ...GROWTH_MODULES, ...PRO_MODULES]

type Limits = { max_branches: number | null; max_staff: number | null; max_resources: number | null }

/** The modules a plan ADDS are true; every other module is false. */
function entitlements(adds: readonly string[], limits: Limits): Record<string, EntitlementSeedValue> {
  return {
    ...limits,
    ...Object.fromEntries(ALL_MODULES.map((k) => [k, adds.includes(k)])),
  }
}

export const DEFAULT_PLANS: readonly PlanSeed[] = [
  {
    name: 'Lite',
    monthlyPrice: '999.00',
    annualPrice: '9990.00',
    entitlements: entitlements(LITE_MODULES, { max_branches: 1, max_staff: 2, max_resources: 5 }),
  },
  {
    name: 'Starter',
    monthlyPrice: '2999.00',
    annualPrice: '29990.00',
    entitlements: entitlements(STARTER_MODULES, { max_branches: 1, max_staff: 5, max_resources: 10 }),
  },
  {
    name: 'Growth',
    monthlyPrice: '4999.00',
    annualPrice: '49990.00',
    entitlements: entitlements(GROWTH_MODULES, { max_branches: 3, max_staff: 25, max_resources: 40 }),
  },
  {
    name: 'Pro',
    monthlyPrice: '7999.00',
    annualPrice: '79990.00',
    // null, not a large number: "unlimited" is a distinct fact.
    entitlements: entitlements(PRO_MODULES, { max_branches: null, max_staff: null, max_resources: null }),
  },
] as const
