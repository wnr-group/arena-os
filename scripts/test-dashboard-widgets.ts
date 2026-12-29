import assert from 'node:assert/strict'
import { OVERVIEW_WIDGETS, OVERVIEW_WIDGET_KEYS, MONEY_KPI_KEYS, planOverview, kpiCardCount } from '../lib/dashboard/widgets'

/**
 * The Overview as data. Part 1 pins the dashboard that existed BEFORE it became
 * widget-based: for every case the old page handled, the plan must reproduce its
 * key-figure strip, its panel grid and the data it loaded.
 */

const REVENUE = 'reports.revenue_bookings'
const PNL = 'reports.profit_loss'
// "Plans retain all current widgets": every widget feature on, and the reports they read.
const ALL = new Set<string>([...OVERVIEW_WIDGET_KEYS, REVENUE, PNL])
const only = (keys: string[]) => new Set(keys)
const plan = (granted: Set<string>, manager = true) => planOverview({ has: (k) => granted.has(k), manager })
const shape = (p: ReturnType<typeof plan>) => p.rows.map((r) => r.cells.map((c) => `${c.width}${c.stack ? '+stack' : ''}:${c.widgets.join(',')}`))

// ── the original page: manager, revenue and P&L reports ──────────────────────
{
  const p = plan(ALL)
  assert.equal(p.kpis.mode, 'money')
  assert.deepEqual(p.kpis.keys, ['dashboard.kpi_revenue', 'dashboard.kpi_bookings', 'dashboard.kpi_occupancy', 'dashboard.kpi_net'])
  assert.equal(kpiCardCount(p), 4)
  assert.deepEqual(shape(p), [
    ['wide:dashboard.trend', 'narrow+stack:dashboard.attention,dashboard.team_today'],
    ['wide:dashboard.right_now', 'narrow:dashboard.revenue_split'],
    ['wide:dashboard.peak_hours', 'narrow:dashboard.top_resources'],
  ])
  assert.equal(p.usesPeriod, true)
  // Everything it used to load.
  assert.deepEqual([...p.needs].sort(), ['money.current', 'money.month', 'money.previous', 'ops.attention', 'ops.counts', 'ops.live', 'ops.staff', 'ops.upcoming'])
  assert.ok(!p.widgets.has('dashboard.kpi_today'), 'the operational strip does not appear beside the revenue cards')
}

// ── the original page for a cashier / non-manager: operational half only ─────
{
  const p = plan(ALL, false)
  assert.equal(p.kpis.mode, 'today')
  assert.equal(kpiCardCount(p), 3)
  assert.deepEqual(shape(p), [['narrow+stack:dashboard.attention'], ['wide:dashboard.right_now']])
  assert.equal(p.usesPeriod, false, 'no period selector without revenue figures')
  assert.ok(![...p.needs].some((n) => n.startsWith('money.') || n === 'ops.staff'), 'a non-manager triggers no money or staff query')
}

// ── a manager whose plan lacks the revenue report: operational half (no revenue figures) ──
{
  const p = plan(only([...OVERVIEW_WIDGET_KEYS, PNL]))
  assert.equal(p.kpis.mode, 'money', 'the P&L card is still a money figure')
  assert.deepEqual(p.kpis.keys, ['dashboard.kpi_net'])
  assert.ok(!p.needs.has('money.current') && !p.needs.has('money.previous'), 'revenue data is not loaded')
  const q = plan(only([...OVERVIEW_WIDGET_KEYS]))
  assert.equal(q.kpis.mode, 'today')
  assert.deepEqual(shape(q), [['narrow+stack:dashboard.attention,dashboard.team_today'], ['wide:dashboard.right_now']])
  assert.ok(![...q.needs].some((n) => n.startsWith('money.')))
}

// ── a manager with revenue but no P&L report: three cards, no month query ────
{
  const p = plan(only([...OVERVIEW_WIDGET_KEYS, REVENUE]))
  assert.deepEqual(p.kpis.keys, ['dashboard.kpi_revenue', 'dashboard.kpi_bookings', 'dashboard.kpi_occupancy'])
  assert.equal(kpiCardCount(p), 3)
  assert.ok(!p.needs.has('money.month'))
}

// ── catalogue integrity ──────────────────────────────────────────────────────
assert.equal(new Set(OVERVIEW_WIDGET_KEYS).size, OVERVIEW_WIDGETS.length, 'keys are unique')
for (const w of OVERVIEW_WIDGETS) {
  assert.ok(w.key.startsWith('dashboard.'), w.key)
  assert.ok(w.data.length > 0, `${w.key} declares its data`)
  assert.ok(w.label && w.description)
}
for (const k of MONEY_KPI_KEYS) assert.ok(OVERVIEW_WIDGET_KEYS.includes(k))
console.log('overview reproduces the pre-widget dashboard')

// ════════════════════════════════════════════════════════════════════════════
// Part 2 — widgets are plan features, presets are only starting points
// ════════════════════════════════════════════════════════════════════════════
import { OVERVIEW_PRESETS, getOverviewWidget } from '../lib/dashboard/widgets'
import { FEATURES, FEATURE_GROUPS, featuresInGroup, getFeature, requiredKeys, unmetDependencies } from '../lib/platform/features/registry'
import { resolveEffective, grantedModules } from '../lib/platform/features/resolve'

// The registry's entries ARE the catalogue's: one list, no restated labels.
assert.deepEqual(featuresInGroup('overview').map((f) => f.key), [...OVERVIEW_WIDGET_KEYS])
for (const w of OVERVIEW_WIDGETS) {
  const f = getFeature(w.key)!
  assert.equal(f.label, `Overview: ${w.label}`)
  assert.equal(f.shortLabel, w.label)
  assert.equal(f.module, 'dashboard')
  assert.deepEqual(requiredKeys(w.key), 'requires' in w ? [...w.requires] : [], `${w.key} dependencies come from the catalogue`)
  for (const r of 'requires' in w ? w.requires : []) assert.ok(getFeature(r), `${w.key} requires a registered feature`)
}
assert.ok(FEATURE_GROUPS.find((g) => g.id === 'overview')?.presets?.length === 4)

// ── each widget is its own switch ────────────────────────────────────────────
for (const w of OVERVIEW_WIDGETS) {
  // With every report but ONLY this widget's feature, exactly this widget shows.
  assert.deepEqual([...plan(only([w.key, REVENUE, PNL])).widgets], [w.key], `${w.key} alone shows alone`)
}
// A widget without its own feature never shows, even with the report it reads.
assert.equal(plan(only([REVENUE, PNL])).widgets.size, 0)
// A widget whose report is missing stays hidden: the dependency is enforced at runtime too.
assert.equal(plan(only(['dashboard.kpi_revenue', 'dashboard.trend'])).widgets.size, 0)
assert.equal(plan(only(['dashboard.kpi_net', REVENUE])).widgets.size, 0)
// Role is separate from the plan: a cashier never gets money or team widgets.
assert.deepEqual([...plan(ALL, false).widgets].sort(), ['dashboard.attention', 'dashboard.kpi_today', 'dashboard.right_now'])

// ── layout adapts: hidden widgets leave no hole ──────────────────────────────
{
  assert.deepEqual(shape(plan(only(['dashboard.attention']))), [['narrow+stack:dashboard.attention']])
  assert.deepEqual(shape(plan(only(['dashboard.trend', REVENUE]))), [['wide:dashboard.trend']])
  assert.deepEqual(shape(plan(only(['dashboard.peak_hours', REVENUE]))), [['wide:dashboard.peak_hours']])
  assert.deepEqual(shape(plan(only(['dashboard.top_resources', REVENUE]))), [['narrow:dashboard.top_resources']])
  assert.equal(kpiCardCount(plan(only(['dashboard.kpi_revenue', 'dashboard.kpi_occupancy', REVENUE]))), 2)
  const none = plan(only([]))
  assert.equal(none.kpis.mode, 'none')
  assert.deepEqual(none.rows, [])
  assert.equal(none.needs.size, 0, 'nothing shown, nothing loaded')
}

// ── data is loaded only for what shows ───────────────────────────────────────
{
  const needs = (keys: string[]) => [...plan(only(keys)).needs].sort()
  assert.deepEqual(needs(['dashboard.right_now']), ['ops.live', 'ops.upcoming'])
  assert.deepEqual(needs(['dashboard.team_today']), ['ops.staff'])
  assert.deepEqual(needs(['dashboard.kpi_net', PNL]), ['money.month'])
  assert.deepEqual(needs(['dashboard.peak_hours', REVENUE]), ['money.current'])
  assert.deepEqual(needs(['dashboard.kpi_revenue', REVENUE]), ['money.current', 'money.previous'])
  assert.deepEqual(needs(['dashboard.kpi_bookings', REVENUE]), ['money.current', 'money.previous', 'ops.counts'])
}

// ── presets ──────────────────────────────────────────────────────────────────
{
  const byId = Object.fromEntries(OVERVIEW_PRESETS.map((p) => [p.id, p.keys as readonly string[]]))
  const ids = ['basic', 'business', 'advanced', 'executive']
  assert.deepEqual(OVERVIEW_PRESETS.map((p) => p.id), ids)
  // Each preset contains the one before it (so tiered plans can inherit), and only real widgets.
  for (let i = 0; i < ids.length; i++) {
    for (const k of byId[ids[i]]) assert.ok(getOverviewWidget(k), `${ids[i]}: ${k} is a widget`)
    if (i > 0) for (const k of byId[ids[i - 1]]) assert.ok(byId[ids[i]].includes(k), `${ids[i]} includes everything in ${ids[i - 1]}`)
    if (i > 0) assert.ok(byId[ids[i]].length > byId[ids[i - 1]].length, `${ids[i]} adds something`)
  }
  assert.deepEqual([...byId.executive].sort(), [...OVERVIEW_WIDGET_KEYS].sort(), 'Executive is every widget')

  // A preset plus the reports its widgets read has no unmet dependency; without them it does,
  // which is what the editor resolves by adding the report and saying so.
  for (const id of ids) assert.deepEqual(unmetDependencies(new Set<string>([...byId[id], REVENUE, PNL])), [], `${id} + reports is consistent`)
  assert.ok(unmetDependencies(new Set(byId.business)).length > 0, 'Business needs the revenue report')
  assert.deepEqual(unmetDependencies(new Set(byId.basic)), [], 'Basic needs no report')

  // What each version actually shows, as a manager.
  const reports = [REVENUE, PNL]
  const shows = (id: string) => [...plan(only([...byId[id], ...reports])).widgets].sort()
  assert.equal(plan(only([...byId.basic])).kpis.mode, 'today')
  assert.deepEqual(shows('basic'), ['dashboard.attention', 'dashboard.kpi_today', 'dashboard.right_now'])
  assert.equal(plan(only([...byId.business, ...reports])).kpis.mode, 'money')
  assert.ok(!shows('business').includes('dashboard.revenue_split') && !shows('business').includes('dashboard.kpi_net'))
  assert.ok(shows('advanced').includes('dashboard.peak_hours') && !shows('advanced').includes('dashboard.kpi_net'))
  assert.equal(plan(only([...byId.executive, ...reports])).widgets.size, OVERVIEW_WIDGETS.length - 1, 'all but the operational strip, which stands in for the revenue cards')
  assert.ok(![...plan(only([...byId.basic])).needs].some((n) => n.startsWith('money.')), 'Basic loads no money data')

  // Customising after a preset: swap one widget and the plan shows exactly that.
  const custom = only([...byId.business.filter((k) => k !== 'dashboard.trend'), 'dashboard.peak_hours', ...reports])
  const cw = plan(custom).widgets
  assert.ok(!cw.has('dashboard.trend') && cw.has('dashboard.peak_hours') && cw.has('dashboard.kpi_revenue'))
}

// ── plan inheritance works on widgets like any module ────────────────────────
{
  const lower = { id: 'a', tier: 1, entitlements: Object.fromEntries(OVERVIEW_PRESETS[0].keys.map((k) => [k, true])) }
  const upper = { id: 'b', tier: 2, entitlements: { 'dashboard.peak_hours': true, [REVENUE]: true } }
  const eff = grantedModules(resolveEffective({ current: upper, ladder: [lower, upper], universal: [] }).entitlements)
  const p = planOverview({ has: (k) => eff.has(k), manager: true })
  assert.ok(p.widgets.has('dashboard.right_now') && p.widgets.has('dashboard.peak_hours'), 'inherits Basic and adds one widget')
  assert.ok(!p.widgets.has('dashboard.trend'))
}
assert.ok(FEATURES.every((f) => !f.key.startsWith('dashboard.') || f.group === 'overview'))
console.log('dashboard widgets are independent plan features; presets are starting points')
