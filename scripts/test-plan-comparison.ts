import assert from 'node:assert/strict'
import {
  CUSTOMER_LEVEL_KEY,
  DASHBOARD_LEVEL_KEY,
  cellText,
  LIMITS_OF_LAYOUT,
  defaultLayout,
  displayableFeatures,
  filterGroups,
  getDisplayFeature,
  isLimitKey,
  levelFor,
  levelIdFor,
  layoutProblem,
  placeUnassigned,
  planHas,
  summaryText,
  publicGroups,
  rowLabel,
  unassignedFeatures,
  type ComparisonLayout,
} from '../lib/platform/plans/comparison-layout'
import { FEATURES, RETIRED_FEATURE_KEYS } from '../lib/platform/features/registry'
import { OVERVIEW_PRESETS } from '../lib/dashboard/widgets'
import { customerLevelFor } from '../lib/customers/features'

/**
 * The pricing comparison's layout is presentation. These tests pin both halves of
 * that: the layout rules work (categories, labels, order, visibility, search,
 * search), and nothing a layout can say changes who gets a tick.
 */

const ent = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, true]))
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

// ── the default layout: complete, no duplicates, nothing retired ─────────────
{
  const d = defaultLayout()
  const keys = d.flatMap((g) => g.items.map((i) => i.featureKey))
  assert.equal(new Set(keys).size, keys.length, 'a feature appears once')
  assert.deepEqual([...keys].sort(), displayableFeatures().map((f) => f.key).sort(), 'every catalogue feature is on the default page')
  assert.ok(keys.every((k) => !RETIRED_FEATURE_KEYS.has(k)), 'retired keys never appear')
  assert.deepEqual(unassignedFeatures(d), [], 'nothing is forgotten by default')
  assert.equal(layoutProblem(d), null, 'the default layout is itself valid')
  assert.ok(d.every((g) => g.active && g.items.every((i) => i.active && i.label === null)))
}

// ── unassigned features: a new feature is never silently missing ─────────────
{
  const d = clone(defaultLayout())
  const removed = d[0].items.pop()!
  assert.deepEqual(unassignedFeatures(d).map((f) => f.key), [removed.featureKey])
  // A HIDDEN row still counts as placed (it is a decision, not an omission).
  const h = clone(defaultLayout())
  h[0].items[0].active = false
  assert.deepEqual(unassignedFeatures(h), [])
}

// ── a new feature is placed for review, not lost ─────────────────────────────
{
  const d = clone(defaultLayout())
  const lastOfFirst = d[0].items.pop()!
  const placed = placeUnassigned(d)
  assert.deepEqual(placed.added, [lastOfFirst.featureKey])
  const home = placed.layout.find((g) => g.items.some((i) => i.featureKey === lastOfFirst.featureKey))!
  assert.equal(home.id, d[0].id, 'it goes back to the category that holds its module')
  const row = home.items.find((i) => i.featureKey === lastOfFirst.featureKey)!
  assert.ok(row.active && row.label === null, 'visible, with its own name')
  assert.deepEqual(unassignedFeatures(placed.layout), [])
  assert.equal(layoutProblem(placed.layout), null)
  assert.deepEqual(d[0].items.map((i) => i.featureKey).includes(lastOfFirst.featureKey), false, 'the input is not mutated')
  // Nothing missing, or no categories: nothing to do.
  assert.deepEqual(placeUnassigned(defaultLayout()).added, [])
  assert.deepEqual(placeUnassigned([]).added, [])
  // A feature of a module no category holds still lands somewhere visible.
  const lone: ComparisonLayout = [{ id: 'x', title: 'Only', active: true, items: [{ id: 'y', featureKey: displayableFeatures()[0].key, label: null, active: true }] }]
  const all = placeUnassigned(lone)
  assert.equal(all.added.length, displayableFeatures().length - 1)
  // The usage limits are not features of a module: they get a category of their own, last.
  assert.equal(all.layout.length, 2)
  assert.equal(all.layout[1].title, 'Usage limits')
  assert.deepEqual(all.layout[1].items.map((i) => i.featureKey), ['max_branches', 'max_staff', 'max_resources'])
}

// ── usage limits are rows: editable, movable, hideable, and shown as values ───
{
  const d = defaultLayout()
  assert.equal(d[d.length - 1].title, 'Usage limits', 'the default layout ends with the limits')
  assert.deepEqual(d.slice(0, -1).flatMap((g) => g.items).filter((i) => isLimitKey(i.featureKey)), [], 'a limit is in no feature category')
  assert.ok(getDisplayFeature('max_staff'), 'a limit is a valid row')
  assert.equal(layoutProblem(d), null)
  // Relabel, move into another category and hide: it all survives into the public rows as a limit row.
  const moved: ComparisonLayout = d.map((g) => ({ ...g, items: [...g.items] }))
  const limits = moved[moved.length - 1]
  const staff = limits.items.find((i) => i.featureKey === 'max_staff')!
  limits.items = limits.items.filter((i) => i !== staff)
  moved[0].items.push({ ...staff, label: 'Team logins' })
  limits.items.find((i) => i.featureKey === 'max_branches')!.active = false
  assert.equal(layoutProblem(moved), null)
  const pub = publicGroups(moved)
  const staffRow = pub[0].rows.find((r) => r.key === 'max_staff')
  assert.equal(staffRow?.label, 'Team logins')
  assert.equal(staffRow?.kind, 'limit')
  assert.deepEqual(pub[pub.length - 1].rows.map((r) => r.key), ['max_resources'], 'a hidden limit is not shown')
  // A saved layout that predates limit rows: the editor adds a "Usage limits" category, nothing else changes.
  const old = d.slice(0, -1)
  const fixed = placeUnassigned(old)
  assert.deepEqual(fixed.added, ['max_branches', 'max_staff', 'max_resources'])
  assert.equal(fixed.layout[fixed.layout.length - 1].title, 'Usage limits')
  // Limits never carry custom text (there is no tick to replace).
  const withText = publicGroups([{ id: 'g', title: 'T', active: true, items: [{ id: 'i', featureKey: 'max_staff', label: null, active: true, texts: { p: 'x' } }] }])
  assert.equal(withText[0].rows[0].texts, undefined)
}

// ── the dashboard is one row: Basic / Business / Advanced / Executive ─────────
{
  const d = defaultLayout()
  const keys = d.flatMap((g) => g.items.map((i) => i.featureKey))
  assert.equal(keys.filter((k) => k === DASHBOARD_LEVEL_KEY).length, 1, 'exactly one dashboard row')
  assert.ok(!keys.some((k) => k.startsWith('dashboard.') && k !== DASHBOARD_LEVEL_KEY), 'its individual widgets are not listed')
  assert.ok(FEATURES.some((f) => f.key === 'dashboard.kpi_revenue'), 'they still exist as plan features')
  // A widget cannot be put on the page by hand; the level row can.
  const base = clone(defaultLayout())
  const widgetProblem = clone(base)
  widgetProblem[0].items.push({ id: 'w', featureKey: 'dashboard.kpi_revenue', label: null, active: true })
  assert.match(layoutProblem(widgetProblem)!, /no longer in the catalogue/)
  // It renders as words, not a tick.
  const row = publicGroups(base).flatMap((g) => g.rows).find((r) => r.key === DASHBOARD_LEVEL_KEY)!
  assert.equal(row.kind, 'level')
  assert.equal(row.label, 'Dashboard overview')
  // The words come from the plan's real widgets, and grant nothing.
  const presets = OVERVIEW_PRESETS
  for (const p of presets) assert.equal(levelFor(Object.fromEntries(p.keys.map((k) => [k, true]))), p.label)
  assert.equal(levelFor({}), null)
  assert.equal(levelFor({ 'dashboard.peak_hours': true }), 'Custom')
  assert.equal(levelFor({ ...Object.fromEntries(presets[1].keys.map((k) => [k, true])), 'dashboard.peak_hours': true }), 'Business', 'a plan between two versions shows the one it fully has')
  // Wording a version differently is custom text on the row: it replaces the name for that plan only,
  // and never changes which version a plan has.
  const basicPlan = Object.fromEntries(presets[0].keys.map((k) => [k, true]))
  assert.equal(levelIdFor(basicPlan), 'basic')
  const P1 = '11111111-1111-4111-8111-111111111111'
  const P2 = '22222222-2222-4222-8222-222222222222'
  const levelLayout: ComparisonLayout = [{ id: 'd', title: 'Dashboard', active: true, items: [
    { id: 'l', featureKey: DASHBOARD_LEVEL_KEY, label: null, active: true, texts: { [P1]: 'Simple dashboard overview', [P2]: 'Advanced dashboard analytics' } },
  ] }]
  const levelRow = publicGroups(levelLayout)[0].rows[0]
  assert.equal(levelRow.kind, 'level')
  assert.deepEqual(levelRow.texts, { [P1]: 'Simple dashboard overview', [P2]: 'Advanced dashboard analytics' })
  const p1 = { id: P1, entitlements: basicPlan }
  const p2 = { id: P2, entitlements: Object.fromEntries(presets[1].keys.map((k) => [k, true])) }
  const p3 = { id: '33333333-3333-4333-8333-333333333333', entitlements: Object.fromEntries(presets[2].keys.map((k) => [k, true])) }
  assert.equal(cellText(levelRow, p1), 'Simple dashboard overview')
  assert.equal(cellText(levelRow, p2), 'Advanced dashboard analytics')
  assert.equal(cellText(levelRow, p3), null, 'a plan with no text shows its version name')
  assert.equal(cellText(levelRow, { id: P1, entitlements: {} }), null, 'a plan with no dashboard shows nothing, whatever text is stored')
  assert.equal(levelIdFor(p1.entitlements), 'basic', 'the text did not change the version')
  const biz = Object.fromEntries(presets[1].keys.map((k) => [k, true]))
  // A new feature of the dashboard module is still placed for review, including the level row.
  const missingLevel = clone(base)
  for (const g of missingLevel) g.items = g.items.filter((i) => i.featureKey !== DASHBOARD_LEVEL_KEY)
  assert.deepEqual(placeUnassigned(missingLevel).added, [DASHBOARD_LEVEL_KEY])
}

// ── custom words instead of a tick ───────────────────────────────────────────
{
  const [a, b] = displayableFeatures()
  const P1 = '11111111-1111-4111-8111-111111111111'
  const P2 = '22222222-2222-4222-8222-222222222222'
  const layout: ComparisonLayout = [
    { id: 'g', title: 'Reporting', active: true, items: [
      { id: 'i1', featureKey: a.key, label: 'Sales summary', active: true, texts: { [P1]: 'Daily summary', [P2]: '  Weekly report  ', other: '   ' } },
      { id: 'i2', featureKey: b.key, label: 'Plain', active: true },
    ] },
  ]
  const rows = publicGroups(layout)[0].rows
  assert.deepEqual(rows[0].texts, { [P1]: 'Daily summary', [P2]: 'Weekly report' }, 'trimmed, blanks dropped')
  assert.equal(rows[1].texts, undefined, 'a row with no text carries none')

  // The words replace the tick ONLY for a plan that really includes the feature.
  const withFeature = { id: P1, entitlements: ent(a.key) }
  const withoutFeature = { id: P2, entitlements: {} }
  assert.equal(cellText(rows[0], withFeature), 'Daily summary')
  assert.equal(cellText(rows[0], withoutFeature), null, 'text stored for a plan without the feature is never shown')
  assert.equal(cellText(rows[1], withFeature), null)
  assert.equal(planHas(withoutFeature.entitlements, a.key), false, 'and the text did not grant anything')
  assert.equal(planHas(withFeature.entitlements, a.key), true)

  // Search finds the words too.
  assert.deepEqual(filterGroups(publicGroups(layout), { query: 'weekly' }).flatMap((g) => g.rows.map((r) => r.label)), ['Sales summary'])
  // The dashboard row takes custom text too (it replaces the version name).
  const lvl = publicGroups([{ id: 'x', title: 'D', active: true, items: [{ id: 'l', featureKey: DASHBOARD_LEVEL_KEY, label: null, active: true, texts: { [P1]: 'nope' } }] }])[0].rows[0]
  assert.deepEqual(lvl.texts, { [P1]: 'nope' })
  // Validation.
  const long = clone(layout)
  long[0].items[0].texts = { [P1]: 'z'.repeat(LIMITS_OF_LAYOUT.textMax + 1) }
  assert.match(layoutProblem(long)!, /cell text/)
  assert.equal(layoutProblem(layout), null)
}

// ── Customer Management is one row: Basic list / Full CRM / Full CRM + Loyalty ──
{
  const d = defaultLayout()
  const keys = d.flatMap((g) => g.items.map((i) => i.featureKey))
  assert.equal(keys.filter((k) => k === CUSTOMER_LEVEL_KEY).length, 1, 'exactly one customer row')
  assert.ok(!keys.some((k) => k.startsWith('customers.') && k !== CUSTOMER_LEVEL_KEY), 'the three customer features are not listed one by one')
  assert.ok(FEATURES.filter((f) => f.key.startsWith('customers.')).length === 3, 'they still exist as plan features')
  for (const k of ['customers.basic_list', 'customers.crm', 'customers.loyalty']) {
    const l = clone(d)
    l[0].items.push({ id: 'w', featureKey: k, label: null, active: true })
    assert.match(layoutProblem(l)!, /no longer in the catalogue/, `${k} cannot be put on the page by hand`)
  }
  assert.equal(publicGroups(d).flatMap((g) => g.rows).find((r) => r.key === CUSTOMER_LEVEL_KEY)!.kind, 'level')

  // Every combination of the three features reads as one phrase.
  const expected: Record<string, string | null> = {
    '': null,
    list: 'Basic list',
    crm: 'Full CRM', // CRM needs the list in a real plan, but the wording does not depend on it
    'list+crm': 'Full CRM',
    loyalty: 'Loyalty only',
    'list+loyalty': 'Basic list + Loyalty',
    'crm+loyalty': 'Full CRM + Loyalty',
    'list+crm+loyalty': 'Full CRM + Loyalty',
  }
  const keyOf: Record<string, string> = { list: 'customers.basic_list', crm: 'customers.crm', loyalty: 'customers.loyalty' }
  for (const [combo, text] of Object.entries(expected)) {
    const granted = combo === '' ? [] : combo.split('+').map((c) => keyOf[c])
    const e = ent(...granted)
    assert.equal(customerLevelFor((k) => planHas(e, k)), text, `combination “${combo || 'none'}”`)
    assert.equal(summaryText(CUSTOMER_LEVEL_KEY, e), text)
  }
  // Custom words replace it only where the plan has something to describe.
  const P1 = '11111111-1111-4111-8111-111111111111'
  const row = { key: CUSTOMER_LEVEL_KEY, texts: { [P1]: 'Customer book' } }
  assert.equal(cellText(row, { id: P1, entitlements: ent('customers.basic_list') }), 'Customer book')
  assert.equal(cellText(row, { id: P1, entitlements: {} }), null)
  // A new feature of this module still gets placed for review, including this row.
  const without = clone(d)
  for (const g of without) g.items = g.items.filter((i) => i.featureKey !== CUSTOMER_LEVEL_KEY)
  assert.deepEqual(placeUnassigned(without).added, [CUSTOMER_LEVEL_KEY])
}

// ── renaming is display only ─────────────────────────────────────────────────
{
  const d = clone(defaultLayout())
  const item = d[0].items[0]
  const original = rowLabel(item)
  item.label = 'Totally different words'
  assert.equal(rowLabel(item), 'Totally different words')
  assert.equal(item.featureKey, defaultLayout()[0].items[0].featureKey, 'the key is untouched by a rename')
  item.label = '   '
  assert.equal(rowLabel(item), original, 'a blank label falls back to the feature name')
  // Categories too: the title changes, the keys under it do not.
  d[0].title = 'Core operations'
  assert.deepEqual(d[0].items.map((i) => i.featureKey), defaultLayout()[0].items.map((i) => i.featureKey))
}

// ── validation ───────────────────────────────────────────────────────────────
{
  const ok = clone(defaultLayout())
  const first = ok[0].items[0]
  const mutate = (f: (l: ComparisonLayout) => void) => {
    const l = clone(ok)
    f(l)
    return layoutProblem(l)
  }
  assert.equal(layoutProblem(ok), null)
  assert.match(mutate((l) => { l[0].title = '   ' })!, /name/)
  assert.match(mutate((l) => { l[0].title = 'x'.repeat(LIMITS_OF_LAYOUT.titleMax + 1) })!, /under/)
  assert.match(mutate((l) => { l[0].items[0].featureKey = 'not.a_feature' })!, /no longer in the catalogue/)
  assert.match(mutate((l) => { l[0].items[0].featureKey = 'module.reports' })!, /no longer in the catalogue/, 'retired keys cannot be placed')
  assert.match(mutate((l) => { l[1].items.push({ id: 'dup', featureKey: first.featureKey, label: null, active: true }) })!, /more than once/)
  assert.match(mutate((l) => { l[0].items[0].label = 'y'.repeat(LIMITS_OF_LAYOUT.labelMax + 1) })!, /label/)
  assert.match(mutate((l) => { l[0].items[0].label = '  ' })!, /label/, 'an empty label must be cleared (null), not blank')
  assert.match(mutate((l) => { for (const g of l) g.active = false })!, /at least one/, 'a saved layout must show something')
  assert.match(mutate((l) => { for (const g of l) for (const i of g.items) i.active = false })!, /at least one/)
  assert.equal(layoutProblem([]), null, 'an empty layout means "use the default" and is allowed')
  const many = Array.from({ length: LIMITS_OF_LAYOUT.maxGroups + 1 }, (_, i) => ({ id: `g${i}`, title: `G${i}`, active: true, items: [] }))
  assert.match(layoutProblem(many)!, /at most/)
}

// ── what the public page renders ─────────────────────────────────────────────
{
  const [a, b, c] = displayableFeatures()
  const layout: ComparisonLayout = [
    { id: '1', title: '  Core  ', active: true, items: [
      { id: 'i1', featureKey: a.key, label: 'Renamed A', active: true },
      { id: 'i2', featureKey: b.key, label: null, active: false },
      { id: 'i3', featureKey: c.key, label: null, active: true },
    ] },
    { id: '2', title: 'Hidden category', active: false, items: [{ id: 'i4', featureKey: a.key === c.key ? b.key : displayableFeatures()[3].key, label: null, active: true }] },
    { id: '3', title: 'Empty after hiding', active: true, items: [{ id: 'i5', featureKey: displayableFeatures()[4].key, label: null, active: false }] },
  ]
  const pub = publicGroups(layout)
  assert.deepEqual(pub.map((g) => g.title), ['Core'], 'hidden and empty categories do not show; titles are trimmed')
  assert.deepEqual(pub[0].rows, [{ key: a.key, label: 'Renamed A', kind: 'tick' }, { key: c.key, label: c.label, kind: 'tick' }], 'hidden rows drop; labels fall back to the feature name; order is kept')
  // A key that has since left the catalogue is dropped, not shown as a ghost.
  const ghost = clone(layout)
  ghost[0].items.push({ id: 'g', featureKey: 'module.reports', label: 'Reports', active: true })
  assert.ok(!publicGroups(ghost)[0].rows.some((r) => r.key === 'module.reports'))
}

// ── availability is the plan's own entitlements, strictly ────────────────────
{
  assert.equal(planHas({ 'a.b': true }, 'a.b'), true)
  for (const v of [false, null, 0, 1, 'true', 'yes', undefined, {}]) assert.equal(planHas({ 'a.b': v }, 'a.b'), false, `${String(v)} is not a grant`)
  assert.equal(planHas({}, 'a.b'), false)
}

// ── display configuration can never change who gets a tick ───────────────────
{
  const plans = [
    { entitlements: ent(displayableFeatures()[0].key, displayableFeatures()[1].key) },
    { entitlements: ent(displayableFeatures()[1].key) },
  ]
  const tickMatrix = (layout: ComparisonLayout) =>
    Object.fromEntries(
      publicGroups(layout).flatMap((g) => g.rows).map((r) => [r.key, plans.map((p) => planHas(p.entitlements, r.key))]),
    )
  const base = defaultLayout()
  const reorganised = clone(base).reverse().map((g) => ({ ...g, title: g.title.toUpperCase(), items: [...g.items].reverse().map((i) => ({ ...i, label: `x ${i.featureKey}` })) }))
  assert.deepEqual(tickMatrix(reorganised), tickMatrix(base), 'rename + reorder + relabel leave every tick exactly where it was')
  // Hiding a row removes the row, it does not invent or remove a grant.
  const hidden = clone(base)
  hidden[0].items[0].active = false
  const m = tickMatrix(hidden)
  assert.ok(!(hidden[0].items[0].featureKey in m))
  for (const [k, ticks] of Object.entries(m)) assert.deepEqual(ticks, tickMatrix(base)[k])
  // Layout functions do not mutate what they are given.
  const frozen = clone(base)
  publicGroups(base)
  unassignedFeatures(base)
  layoutProblem(base)
  assert.deepEqual(base, frozen)
}

// ── search ───────────────────────────────────────────────────────────────────
{
  const [a, b, c] = displayableFeatures()
  const layout: ComparisonLayout = [
    { id: '1', title: 'Operations', active: true, items: [
      { id: 'i1', featureKey: a.key, label: 'Everyone gets this', active: true },
      { id: 'i2', featureKey: b.key, label: 'Only premium', active: true },
      { id: 'i3', featureKey: c.key, label: 'Nobody gets this', active: true },
    ] },
    { id: '2', title: 'Invoicing suite', active: true, items: [{ id: 'i4', featureKey: displayableFeatures()[3].key, label: 'Eway bills', active: true }] },
  ]
  const groups = publicGroups(layout)
  const rows = (q: string) => filterGroups(groups, { query: q }).flatMap((g) => g.rows.map((r) => r.label))
  assert.deepEqual(rows(''), ['Everyone gets this', 'Only premium', 'Nobody gets this', 'Eway bills'])
  assert.deepEqual(rows('premium'), ['Only premium'])
  assert.deepEqual(rows('PREMIUM'), ['Only premium'], 'search ignores case')
  assert.deepEqual(rows('invoicing'), ['Eway bills'], 'a category-name match keeps all its rows')
  assert.deepEqual(rows('operations'), ['Everyone gets this', 'Only premium', 'Nobody gets this'])
  assert.deepEqual(filterGroups(groups, { query: 'zzz' }), [])
  assert.deepEqual(filterGroups(groups, { query: '  ' }).map((g) => g.title), ['Operations', 'Invoicing suite'], 'a blank search shows everything')
}

console.log('pricing comparison layout is presentation only')
