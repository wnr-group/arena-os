import assert from 'node:assert/strict'
import {
  breakdownPlan,
  grantedModules,
  resolveEffective,
  type EntitlementValue,
  type LadderPlan,
} from '../lib/platform/features/resolve'
import {
  FEATURES,
  LIMITS,
  featureLabel,
  requiredKeys,
  unmetDependencies,
} from '../lib/platform/features/registry'

// Plans are named for nothing: the resolver must work off `tier` alone.
const plan = (id: string, tier: number | null, e: Record<string, EntitlementValue>): LadderPlan => ({
  id,
  tier,
  entitlements: e,
})
const lite = plan('p-lite', 1, { 'module.expenses': true, max_staff: 3, max_branches: 1 })
const starter = plan('p-starter', 2, { 'module.roster': true, 'module.payroll': false, max_staff: 10 })
const growth = plan('p-growth', 3, { 'module.payroll': true, 'module.inventory': true, max_branches: 5 })
const business = plan('p-business', 4, { 'module.events': true, max_staff: null, max_branches: null })
const ladder = [business, lite, growth, starter] // deliberately unsorted

const eff = (current: LadderPlan, universal: string[] = [], l = ladder) =>
  resolveEffective({ current, ladder: l, universal })
const mods = (current: LadderPlan, universal: string[] = [], l = ladder) =>
  [...grantedModules(eff(current, universal, l).entitlements)].sort()

// ── cumulative inheritance ───────────────────────────────────────────────────
assert.deepEqual(mods(lite), ['module.expenses'])
assert.deepEqual(mods(starter), ['module.expenses', 'module.roster'])
assert.deepEqual(mods(growth), ['module.expenses', 'module.inventory', 'module.payroll', 'module.roster'])
assert.deepEqual(mods(business), [
  'module.events', 'module.expenses', 'module.inventory', 'module.payroll', 'module.roster',
])

// A higher tier's explicit `false` never revokes what a lower tier granted.
const stingy = plan('p-x', 5, { 'module.expenses': false })
assert.ok(grantedModules(eff(stingy).entitlements).has('module.expenses'))

// ── limits: nearest definition wins, null (unlimited) is a definition ───────
assert.equal(eff(lite).entitlements.max_staff, 3)
assert.equal(eff(starter).entitlements.max_staff, 10, 'own tier overrides lower')
assert.equal(eff(growth).entitlements.max_staff, 10, 'inherits nearest lower definition')
assert.equal(eff(growth).entitlements.max_branches, 5)
assert.equal(eff(business).entitlements.max_staff, null, 'unlimited replaces a finite cap')
assert.equal(eff(starter).entitlements.max_branches, 1, 'limit inherited from lite')

// ── universal ────────────────────────────────────────────────────────────────
const u = ['module.website']
assert.ok(grantedModules(eff(lite, u).entitlements).has('module.website'))
assert.ok(grantedModules(eff(business, u).entitlements).has('module.website'))
assert.equal(eff(lite, u).sources['module.website'].kind, 'universal')
// Removing it from the universal list removes it (and nothing else).
assert.ok(!grantedModules(eff(lite, []).entitlements).has('module.website'))
// A plan's own `false` does not undo a universal grant.
assert.ok(grantedModules(eff(plan('p-f', 1, { 'module.website': false }), u, []).entitlements).has('module.website'))
// Universal is module-only: a limit key in the universal list is just a boolean grant, never a number.
assert.equal(eff(lite, ['max_staff']).entitlements.max_staff, 3)

// ── off-ladder plans (null tier) ─────────────────────────────────────────────
const grandfathered = plan('p-gf', null, { 'module.payroll': true, max_staff: null })
const withGf = [...ladder, grandfathered]
assert.deepEqual(mods(grandfathered, [], withGf), ['module.payroll'], 'inherits nothing')
assert.ok(!mods(lite, [], withGf).includes('module.payroll'), 'is inherited by nothing')
assert.equal(eff(business, [], withGf).entitlements.max_staff, null)
assert.equal(eff(lite, [], withGf).entitlements.max_staff, 3)

// ── retired lower tier still feeds the ladder; unsorted input is fine ───────
assert.deepEqual(mods(starter, [], [starter, lite]), ['module.expenses', 'module.roster'])

// ── tier gaps / insertion: renaming or inserting a tier changes nothing ─────
const inserted = plan('p-mid', 2.5 as unknown as number, { 'module.tips': true })
const withMid = [...ladder, inserted]
assert.ok(!mods(starter, [], withMid).includes('module.tips'))
assert.ok(mods(growth, [], withMid).includes('module.tips'))

// ── equal tiers share ────────────────────────────────────────────────────────
const sibling = plan('p-sib', 2, { 'module.tips': true })
assert.ok(mods(starter, [], [...ladder, sibling]).includes('module.tips'))

// ── upgrade / downgrade recompute from scratch (no stored state) ────────────
const before = mods(growth)
const after = mods(starter)
assert.ok(before.length > after.length)
assert.deepEqual(after, mods(starter), 'deterministic')

// ── breakdown for the preview ────────────────────────────────────────────────
const b = breakdownPlan({ current: growth, ladder, universal: ['module.website'] })
assert.deepEqual(b.universal, ['module.website'])
assert.deepEqual(b.inherited.map((i) => i.key).sort(), ['module.expenses', 'module.roster'])
assert.deepEqual(b.inherited.find((i) => i.key === 'module.roster')?.fromPlanId, 'p-starter')
assert.deepEqual(b.introduced.sort(), ['module.inventory', 'module.payroll'])
assert.equal(b.limits.max_branches.own, true)
assert.equal(b.limits.max_staff.own, false)
assert.equal(b.limits.max_staff.fromPlanId, 'p-starter')

// ── registry integrity ───────────────────────────────────────────────────────
const keys = FEATURES.map((f) => f.key)
assert.equal(new Set(keys).size, keys.length, 'no duplicate feature keys')
assert.ok(keys.every((k) => /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(k)), 'keys match the DB check')
assert.ok(LIMITS.every((l) => /^max_/.test(l.key)))
for (const f of FEATURES) for (const r of f.requires ?? []) assert.ok(keys.includes(r), `${f.key} requires unknown ${r}`)
assert.deepEqual(requiredKeys('module.waitlist'), ['module.table_reservations'])
assert.deepEqual(unmetDependencies(new Set(['module.waitlist'])), [
  { key: 'module.waitlist', missing: ['module.table_reservations'] },
])
assert.deepEqual(unmetDependencies(new Set(['module.waitlist', 'module.table_reservations'])), [])
assert.equal(featureLabel('module.something_new'), 'Something new', 'unknown keys still read as words')

console.log('plan tier tests passed')

// ── the registry mirrors the sidebar ─────────────────────────────────────────
import { NAV_ITEMS, NAV_MODULE_KEYS, SECTION_TABS } from '../lib/nav/tenant-nav'
import { FEATURE_MODULES, getFeature } from '../lib/platform/features/registry'
{
  const navKeys = new Set<string>(NAV_MODULE_KEYS)
  for (const k of navKeys) assert.ok(getFeature(k), `sidebar uses ${k} but the registry does not list it`)
  // Every registry feature is either a sidebar entry or explicitly an in-page capability.
  for (const f of FEATURES) assert.ok(f.inPage || navKeys.has(f.key), `${f.key} is in the registry but no sidebar entry uses it (mark inPage if intended)`)
  for (const f of FEATURES) assert.ok(FEATURE_MODULES.some((m) => m.id === f.module), `${f.key} has an unknown module`)
  const tabKeys = SECTION_TABS.flatMap((s) => s.tabs.flatMap((t) => (t.module ? [t.module].flat() : [])))
  for (const k of tabKeys) assert.ok(getFeature(k), `tab uses unknown ${k}`)
  // Only these sidebar entries are always on.
  const open = NAV_ITEMS.filter((i) => !i.module && !i.section).map((i) => i.label).sort()
  assert.deepEqual(open, ['Billing', 'Business Profile', 'My Payslips', 'Overview'])
  console.log('registry mirrors the sidebar')
}

// ── pricing: weekday/weekend pricing is its own selectable feature ─────────
import { WEEKDAY_WEEKEND_KEY } from '../lib/platform/features/registry'
{
  const f = getFeature(WEEKDAY_WEEKEND_KEY)
  assert.equal(WEEKDAY_WEEKEND_KEY, 'pricing.weekday_weekend')
  assert.ok(f && f.group === 'pricing' && f.inPage, 'listed under Pricing, as an in-page capability')
  assert.deepEqual(requiredKeys(WEEKDAY_WEEKEND_KEY), [], 'independent of every other feature')
  for (const k of ['pricing.tax_rates', 'pricing.happy_hours', 'pricing.promo_codes']) {
    assert.ok(featuresInGroup('pricing').some((x) => x.key === k), `${k} is in the Pricing group`)
    assert.deepEqual(requiredKeys(k), [], `${k} is independent`)
  }
  assert.ok(!getFeature('module.pricing_offers'), 'the all-in-one switch is gone from the catalogue')
  // Independent per plan, and inherited like any module.
  const withIt = plan('p-w', 1, { [WEEKDAY_WEEKEND_KEY]: true })
  const without = plan('p-n', 2, { 'module.expenses': true })
  assert.ok(grantedModules(eff(withIt).entitlements).has(WEEKDAY_WEEKEND_KEY))
  assert.ok(!grantedModules(eff(plan('p-x', 1, {})).entitlements).has(WEEKDAY_WEEKEND_KEY))
  assert.ok(grantedModules(eff(without, [], [withIt]).entitlements).has(WEEKDAY_WEEKEND_KEY), 'a higher tier inherits it')
  console.log('weekday/weekend pricing is a standalone feature')
}

// ── customers: three independent features, any combination ────────────────
import { CUSTOMER_FEATURES } from '../lib/customers/features'
{
  const { basicList, crm, loyalty } = CUSTOMER_FEATURES
  assert.deepEqual([basicList, crm, loyalty], ['customers.basic_list', 'customers.crm', 'customers.loyalty'])
  assert.deepEqual(featuresInGroup('customers').map((f) => f.key), [basicList, crm, loyalty])
  assert.ok(!getFeature('module.customers') && RETIRED_FEATURE_KEYS.has('module.customers'), 'the single switch is retired')
  assert.ok(!getFeature('pricing.loyalty') && RETIRED_FEATURE_KEYS.has('pricing.loyalty'), 'loyalty has one key, not two')

  // The ONE dependency, stated in the registry: a profile is reached through the list.
  assert.deepEqual(requiredKeys(crm), [basicList])
  assert.deepEqual(requiredKeys(basicList), [])
  assert.deepEqual(requiredKeys(loyalty), [], 'loyalty works without the list or CRM')

  // All eight combinations, through the real resolver and dependency check.
  const all = [basicList, crm, loyalty]
  for (let mask = 0; mask < 8; mask++) {
    const chosen = all.filter((_, i) => mask & (1 << i))
    const p = plan('p-c', 1, Object.fromEntries(chosen.map((k) => [k, true])))
    const granted = grantedModules(eff(p, [], [p]).entitlements)
    const got = all.filter((k) => granted.has(k))
    // Nothing is ever granted implicitly: exactly what was chosen is effective.
    assert.deepEqual(got, chosen, `combination ${chosen.join('+') || 'none'} grants exactly itself`)
    const problems = unmetDependencies(granted).map((x) => x.key)
    // Only "CRM without the list" is an invalid combination.
    assert.deepEqual(problems, chosen.includes(crm) && !chosen.includes(basicList) ? [crm] : [], `dependencies for ${chosen.join('+') || 'none'}`)
  }
  // Inheritance never turns one on from another.
  const lower = plan('p-l', 1, { [basicList]: true })
  const upper = plan('p-u', 2, { [loyalty]: true })
  const g = grantedModules(eff(upper, [], [lower, upper]).entitlements)
  assert.ok(g.has(basicList) && g.has(loyalty) && !g.has(crm))
  console.log('customer management features are independent')
}

// ── reports: one independent feature per report page ────────────────────────
import { REPORT_PAGES, REPORT_KEYS } from '../lib/reports/catalogue'
import { featuresInGroup, RETIRED_FEATURE_KEYS } from '../lib/platform/features/registry'
{
  assert.deepEqual([...REPORT_KEYS].sort(), featuresInGroup('reports').map((f) => f.key).sort(), 'every report page has a registry feature and vice versa')
  assert.equal(new Set(REPORT_PAGES.map((r) => r.href)).size, REPORT_PAGES.length, 'one page per report')
  for (const r of REPORT_PAGES) {
    assert.ok(requiredKeys(r.key).length === 0, `${r.key} must not depend on another feature: reports are independent`)
    assert.ok(!/^module\./.test(r.key), 'report keys use their own namespace')
  }
  // Each report tab is gated by exactly its own key.
  const tabs = SECTION_TABS.find((s) => s.id === 'reports')!.tabs
  for (const r of REPORT_PAGES) assert.equal(tabs.find((t) => t.href === r.href)?.module, r.key, `${r.href} tab uses ${r.key}`)
  // The legacy all-in-one switch is retired, and nothing in the catalogue grants it.
  assert.ok(RETIRED_FEATURE_KEYS.has('module.reports') && !getFeature('module.reports'))
  // Expenses and Other income are separate features.
  assert.ok(getFeature('module.expenses') && getFeature('module.other_income'))
  // Any combination resolves independently through the real resolver.
  const p = plan('p-r', 1, { 'reports.profit_loss': true, 'reports.employees': true })
  const g = grantedModules(eff(p).entitlements)
  assert.deepEqual([...g].filter((k) => k.startsWith('reports.')).sort(), ['reports.employees', 'reports.profit_loss'])
  console.log('reports are independent features')
}

// ── card points: warn when a sentence promises something the plan lacks ─────
import { featuresMentioned, highlightWarnings } from '../lib/platform/features/highlights'
{
  const has = new Set(['module.menu', 'module.kitchen'])
  const inc = (k: string) => has.has(k)
  assert.deepEqual(highlightWarnings(['Snack menu, KOT & counter orders'], inc).map((w) => w.missing.map((m) => m.key)), [['module.counter_orders']])
  assert.deepEqual(highlightWarnings(['Menu & KOT'], inc), [], 'included features raise no warning')
  assert.deepEqual(highlightWarnings(['Staff shifts & payroll'], inc)[0].missing.map((m) => m.key).sort(), ['module.payroll', 'module.roster'])
  assert.deepEqual(highlightWarnings(['Friendly support'], inc), [], 'plain text never warns')
  assert.ok(featuresMentioned('Events, Tournaments & Leagues').some((f) => f.key === 'module.events'))
  console.log('card point warnings')
}
