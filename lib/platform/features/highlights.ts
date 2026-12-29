import { FEATURES, type FeatureDef } from './registry'

/**
 * Card points are free text an administrator writes ("Staff shifts & PIN
 * clock-in"). They DESCRIBE a plan and grant nothing — access is decided only by
 * the plan's entitlements. The risk is a point that promises something the plan
 * does not include, so this finds the catalogue features a sentence appears to
 * mention and lets the editor warn when one of them is not in the plan.
 *
 * It is a heuristic (word matching), used to warn, never to authorise or block.
 */

/** Words a sentence might use for a feature, besides its catalogue name. */
const ALIASES: Record<string, string[]> = {
  'customers.basic_list': ['customer list'],
  'customers.crm': ['crm', 'customer profile', 'customer notes'],
  'customers.loyalty': ['loyalty', 'reward points'],
  'reports.revenue_bookings': ['revenue', 'occupancy', 'peak hour'],
  'reports.food_memberships': ['food sales', 'membership sales'],
  'reports.restaurant': ['restaurant report', 'food cost'],
  'reports.profit_loss': ['p&l', 'profit'],
  'reports.employees': ['employee report', 'staff report'],
  'reports.payroll_cost': ['payroll cost', 'wage bill'],
  'reports.events': ['event report', 'events report'],
  'module.expenses': ['expense', 'gstin'],
  'module.other_income': ['other income'],
  'module.bookings': ['booking', 'calendar', 'slot'],
  'module.sessions': ['session', 'timer', 'walk-in', 'walk in'],
  'module.resources': ['station', 'resource', 'floor setup'],
  'module.checkin_scan': ['check-in', 'check in', 'qr'],
  'module.staff': ['staff account', 'role permission', 'team member'],
  'module.attendance': ['attendance', 'clock-in', 'clock in', 'clock-out'],
  'module.roster': ['roster', 'shift'],
  'module.tasks': ['task'],
  'module.performance': ['performance'],
  'module.payroll': ['payroll', 'payslip', 'salary'],
  'module.menu': ['menu'],
  'module.kitchen': ['kot', 'kitchen'],
  'module.incoming_orders': ['incoming order', 'online order', 'auto-accept'],
  'module.take_order': ['take order', 'table order'],
  'module.table_reservations': ['reservation'],
  'module.takeaway_delivery': ['takeaway', 'delivery'],
  'module.tips': ['tip'],
  'module.void_requests': ['void', 'comp request'],
  'module.kitchen_display': ['kitchen display', 'kds'],
  'module.printing': ['printing', 'printer', 'print'],
  'module.floor_sections': ['floor section'],
  'module.waitlist': ['waitlist', 'wait list'],
  'module.counter_orders': ['counter order'],
  'module.inventory': ['inventory', 'stock'],
  'module.website': ['website'],
  'module.google_reviews': ['google review'],
  'pricing.weekday_weekend': ['weekend pricing', 'weekend rate', 'weekday pricing', 'weekday / weekend'],
  'pricing.tax_rates': ['tax rate'],
  'pricing.happy_hours': ['happy hour'],
  'pricing.promo_codes': ['promo'],
  'module.working_hours': ['working hours', 'opening hours'],
  'module.memberships': ['membership', 'prepaid'],
  'module.events': ['event', 'tournament', 'league', 'bracket'],
  'module.payments_setup': ['online payment', 'upi', 'payment gateway'],
  'module.messaging': ['sms', 'whatsapp', 'messaging'],
}

/** Labels too generic to match on their own ("Staff shifts" is the roster, not Staff). */
const LABEL_TOO_GENERIC = new Set(['module.staff'])

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'")

/** Catalogue features a sentence appears to mention. */
export function featuresMentioned(text: string): FeatureDef[] {
  const t = norm(text)
  return FEATURES.filter((f) => [...(LABEL_TOO_GENERIC.has(f.key) ? [] : [f.label]), ...(ALIASES[f.key] ?? [])].some((term) => t.includes(norm(term))))
}

export type HighlightWarning = { index: number; text: string; missing: FeatureDef[] }

/** Card points that mention a feature `isIncluded` says the plan does not have. */
export function highlightWarnings(
  highlights: readonly string[],
  isIncluded: (key: string) => boolean,
): HighlightWarning[] {
  const out: HighlightWarning[] = []
  highlights.forEach((text, index) => {
    const missing = featuresMentioned(text).filter((f) => !isIncluded(f.key))
    if (missing.length > 0) out.push({ index, text, missing })
  })
  return out
}
