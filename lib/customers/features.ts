/**
 * The three Customer Management plan features, by name — so a call site reads
 * `CUSTOMER_FEATURES.crm` rather than repeating a string. They are independent
 * switches in the registry (lib/platform/features/registry.ts); this file only
 * names them. Pure data, no `server-only`.
 *
 *   basicList  the directory: list, search, quick-create, and a profile's header
 *   crm        the full profile: details, booking and wallet history, notes, tags.
 *              Needs basicList (a profile is reached through the directory) — the
 *              registry says so, so the plan editor adds it visibly.
 *   loyalty    the points programme: settings, earning and redeeming at billing,
 *              the points history, the customer portal's points. Needs nothing.
 */
export const CUSTOMER_FEATURES = {
  basicList: 'customers.basic_list',
  crm: 'customers.crm',
  loyalty: 'customers.loyalty',
} as const

/**
 * What the pricing page says a plan's Customer Management is, in one phrase, from
 * the three features it has: "Basic list", "Full CRM", "Full CRM + Loyalty", and
 * the less common mixes ("Basic list + Loyalty", "Loyalty only"). Null when it has
 * none. Display only — it reads the plan's real features and grants nothing.
 */
export function customerLevelFor(has: (key: string) => boolean): string | null {
  const list = has(CUSTOMER_FEATURES.basicList)
  const crm = has(CUSTOMER_FEATURES.crm)
  const loyalty = has(CUSTOMER_FEATURES.loyalty)
  if (crm && loyalty) return 'Full CRM + Loyalty'
  if (crm) return 'Full CRM'
  if (list && loyalty) return 'Basic list + Loyalty'
  if (list) return 'Basic list'
  return loyalty ? 'Loyalty only' : null
}

export type CustomerFeatureKey = (typeof CUSTOMER_FEATURES)[keyof typeof CUSTOMER_FEATURES]
