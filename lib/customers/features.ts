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

export type CustomerFeatureKey = (typeof CUSTOMER_FEATURES)[keyof typeof CUSTOMER_FEATURES]
