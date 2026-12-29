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
