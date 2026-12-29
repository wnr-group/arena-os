/**
 * The dashboard Overview as data: which widgets exist, what each one needs, and
 * how they are laid out. The page renders whatever `planOverview()` returns, so
 * there is one dashboard implementation — a plan changes which widgets appear,
 * never which code runs.
 *
 * Pure data and pure functions: no React, no `server-only`, so the layout rules
 * and the presets are unit-tested without a browser, and the feature registry
 * (lib/platform/features/registry.ts) can derive its entitlement entries from
 * this one list instead of restating the labels.
 *
 * ── Three independent questions, answered in one place ─────────────────────
 *   1. Is the widget available?  its own plan feature (the key), the features it
 *      `requires` (the reports whose figures it shows), and the member's role.
 *   2. What data does it need?   `data`; only the union over the AVAILABLE widgets
 *      is loaded, so a lean plan runs fewer queries.
 *   3. Where does it go?         OVERVIEW_ROWS; empty cells collapse and the rest
 *      widen, so hiding a widget never leaves a hole.
 */

/** A unit of data a widget draws on; loaders in lib/dashboard/overview.ts map to these. */
export type DataNeed =
  | 'money.current' // revenue, bookings, occupancy, split, peak hours, top resources for the period
  | 'money.previous' // the period before it, for the "vs previous" comparisons
  | 'money.month' // month-to-date profit & loss
  | 'ops.counts' // today / live / upcoming / late / pending booking counts
  | 'ops.live' // sessions in progress
  | 'ops.upcoming' // bookings starting in the next 2 hours
  | 'ops.attention' // the "needs attention" sources
  | 'ops.staff' // who is on shift

export type OverviewWidget = {
  /** Plan feature key; also the registry key. */
  key: string
  label: string
  /** One plain sentence for the plan editor. */
  description: string
  kind: 'kpi' | 'panel'
  /** Only owners and managers (the money readers refuse anyone else). */
  managerOnly?: boolean
  /** Other plan features whose figures this widget shows — enforced, never implied. */
  requires?: readonly string[]
  data: readonly DataNeed[]
  /** Responds to the 7 / 30 / 90 day selector. */
  usesPeriod?: boolean
}

const REVENUE_REPORT = 'reports.revenue_bookings'
const PNL_REPORT = 'reports.profit_loss'

export const OVERVIEW_WIDGETS = [
  // ── key figures ───────────────────────────────────────────────────────────
  { key: 'dashboard.kpi_revenue', label: 'Revenue', description: 'Revenue for the chosen period, against the period before.', kind: 'kpi', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current', 'money.previous'], usesPeriod: true },
  { key: 'dashboard.kpi_bookings', label: 'Bookings', description: 'Bookings in the period, and how many sessions are live now.', kind: 'kpi', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current', 'money.previous', 'ops.counts'], usesPeriod: true },
  { key: 'dashboard.kpi_occupancy', label: 'Occupancy', description: 'How much of the bookable time was used.', kind: 'kpi', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current', 'money.previous'], usesPeriod: true },
  { key: 'dashboard.kpi_net', label: 'Net this month', description: 'Month-to-date profit after expenses, other income and payroll.', kind: 'kpi', managerOnly: true, requires: [PNL_REPORT], data: ['money.month'] },
  { key: 'dashboard.kpi_today', label: 'Today at a glance', description: 'Bookings today, live now and items needing attention. Shown when no revenue figures are.', kind: 'kpi', data: ['ops.counts', 'ops.attention'] },
  // ── panels ────────────────────────────────────────────────────────────────
  { key: 'dashboard.trend', label: 'Revenue trend', description: 'A daily revenue chart compared with the previous period.', kind: 'panel', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current', 'money.previous'], usesPeriod: true },
  { key: 'dashboard.attention', label: 'Needs attention', description: 'Late arrivals, unpaid holds, overdue tasks, low stock and other items waiting on someone.', kind: 'panel', data: ['ops.counts', 'ops.attention'] },
  { key: 'dashboard.team_today', label: 'Team today', description: 'Who is on shift and who has clocked in.', kind: 'panel', managerOnly: true, data: ['ops.staff'] },
  { key: 'dashboard.right_now', label: 'Right now', description: 'Sessions in progress and bookings starting in the next two hours.', kind: 'panel', data: ['ops.live', 'ops.upcoming'] },
  { key: 'dashboard.revenue_split', label: 'Revenue by source', description: 'Bookings, food, memberships and service charge as a share of revenue.', kind: 'panel', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current'], usesPeriod: true },
  { key: 'dashboard.peak_hours', label: 'Peak hours', description: 'The hours of the day bookings start.', kind: 'panel', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current'], usesPeriod: true },
  { key: 'dashboard.top_resources', label: 'Most used resources', description: 'The resources booked for the most hours.', kind: 'panel', managerOnly: true, requires: [REVENUE_REPORT], data: ['money.current'], usesPeriod: true },
] as const satisfies readonly OverviewWidget[]

export type OverviewWidgetKey = (typeof OVERVIEW_WIDGETS)[number]['key']

export const OVERVIEW_WIDGET_KEYS: readonly string[] = OVERVIEW_WIDGETS.map((w) => w.key)

const BY_KEY: ReadonlyMap<string, OverviewWidget> = new Map(OVERVIEW_WIDGETS.map((w) => [w.key, w]))
export const getOverviewWidget = (key: string): OverviewWidget | undefined => BY_KEY.get(key)

/** The key-figure cards drawn from the revenue and profit reports, in display order. */
export const MONEY_KPI_KEYS = ['dashboard.kpi_revenue', 'dashboard.kpi_bookings', 'dashboard.kpi_occupancy', 'dashboard.kpi_net'] as const
/** The operational strip: drawn only when no revenue figure is, as before. */
export const TODAY_KPI_KEY = 'dashboard.kpi_today'

// ── presets ──────────────────────────────────────────────────────────────────

export type OverviewPreset = { id: string; label: string; description: string; keys: readonly OverviewWidgetKey[] }

const BASIC = ['dashboard.kpi_today', 'dashboard.attention', 'dashboard.right_now'] as const
const BUSINESS = [...BASIC, 'dashboard.kpi_revenue', 'dashboard.kpi_bookings', 'dashboard.kpi_occupancy', 'dashboard.trend', 'dashboard.team_today'] as const
const ADVANCED = [...BUSINESS, 'dashboard.revenue_split', 'dashboard.peak_hours', 'dashboard.top_resources'] as const

/**
 * Starting points for the plan editor, nothing more. Applying one just ticks
 * those widgets; the plan stores the widgets, never "which preset", so an admin
 * can change any of them afterwards and nothing here can drift out of step with
 * what the plan actually grants. Each is a superset of the one before, which is
 * what lets tiered plans inherit them; a plan that needs a different mix simply
 * ticks it (or sits off the ladder).
 */
export const OVERVIEW_PRESETS: readonly OverviewPreset[] = [
  { id: 'basic', label: 'Basic', description: 'Today at a glance: bookings today, live now, what needs attention, and what is happening right now.', keys: BASIC },
  { id: 'business', label: 'Business', description: 'Basic plus revenue, bookings and occupancy with a revenue trend, and who is on shift.', keys: BUSINESS },
  { id: 'advanced', label: 'Advanced', description: 'Business plus revenue by source, peak hours and the most used resources.', keys: ADVANCED },
  { id: 'executive', label: 'Executive', description: 'Everything, including month-to-date profit.', keys: OVERVIEW_WIDGETS.map((w) => w.key) },
]

/**
 * The dashboard version a plan offers, for display: the highest preset whose
 * widgets the plan includes in full (`basic` … `executive`), `custom` when it has
 * some widgets but not even all of Basic, null when it has none. Read from the
 * plan's real, resolved widget features; it grants nothing and nothing reads it
 * back.
 */
export function dashboardLevelId(has: (key: string) => boolean): string | null {
  const full = OVERVIEW_PRESETS.filter((p) => p.keys.every(has))
  if (full.length > 0) return full[full.length - 1].id
  return OVERVIEW_WIDGETS.some((w) => has(w.key)) ? 'custom' : null
}

/** The version's default name — what it is called until an administrator words it differently. */
export function dashboardLevel(has: (key: string) => boolean): string | null {
  const id = dashboardLevelId(has)
  if (id === null) return null
  return id === 'custom' ? 'Custom' : (OVERVIEW_PRESETS.find((p) => p.id === id)?.label ?? null)
}

// ── layout ───────────────────────────────────────────────────────────────────

export type LayoutCell = {
  /** In a row of two cells: `wide` takes two thirds, `narrow` one third. */
  width: 'wide' | 'narrow'
  /** Several widgets stacked in one column (drawn as a two-column grid when it is alone on its row). */
  stack?: boolean
  widgets: readonly OverviewWidgetKey[]
}

/**
 * The panel grid, row by row. A row keeps only the cells that have an available
 * widget; a lone cell spans the whole row. Reproduces the original page: trend
 * beside the attention/team column, right-now beside the revenue split, peak
 * hours beside the top resources.
 */
export const OVERVIEW_ROWS: readonly { id: string; cells: readonly LayoutCell[] }[] = [
  { id: 'money-and-attention', cells: [{ width: 'wide', widgets: ['dashboard.trend'] }, { width: 'narrow', stack: true, widgets: ['dashboard.attention', 'dashboard.team_today'] }] },
  { id: 'now-and-split', cells: [{ width: 'wide', widgets: ['dashboard.right_now'] }, { width: 'narrow', widgets: ['dashboard.revenue_split'] }] },
  { id: 'peak-and-resources', cells: [{ width: 'wide', widgets: ['dashboard.peak_hours'] }, { width: 'narrow', widgets: ['dashboard.top_resources'] }] },
]

export type PlannedCell = { width: 'wide' | 'narrow'; stack: boolean; widgets: OverviewWidgetKey[] }

export type OverviewPlan = {
  /** Every widget that will render. */
  widgets: ReadonlySet<string>
  /** The key-figure strip: money cards, the operational strip, or nothing. */
  kpis: { mode: 'money' | 'today' | 'none'; keys: string[] }
  rows: { id: string; cells: PlannedCell[] }[]
  /** The union of what the rendered widgets need — and all that is loaded. */
  needs: ReadonlySet<DataNeed>
  /** Whether any rendered widget follows the 7/30/90 day selector. */
  usesPeriod: boolean
}

export type PlanInput = {
  /** Does this workspace's plan include the feature? */
  has: (key: string) => boolean
  /** Owner or manager. */
  manager: boolean
}

/** Available = its own plan feature, the features it requires, and the role. */
export function isWidgetAvailable(w: OverviewWidget, { has, manager }: PlanInput): boolean {
  if (w.managerOnly && !manager) return false
  return has(w.key) && (w.requires ?? []).every(has)
}

/** What the Overview shows for this plan and role, and what it needs loaded for that. */
export function planOverview(input: PlanInput): OverviewPlan {
  const available = new Set(OVERVIEW_WIDGETS.filter((w) => isWidgetAvailable(w, input)).map((w) => w.key as string))

  const moneyKeys = MONEY_KPI_KEYS.filter((k) => available.has(k))
  // The operational strip stands in for the revenue cards, exactly as the page always did.
  const mode: OverviewPlan['kpis']['mode'] = moneyKeys.length > 0 ? 'money' : available.has(TODAY_KPI_KEY) ? 'today' : 'none'
  const kpiKeys = mode === 'money' ? [...moneyKeys] : mode === 'today' ? [TODAY_KPI_KEY] : []
  if (mode !== 'today') available.delete(TODAY_KPI_KEY)

  const rows = OVERVIEW_ROWS.map((row) => ({
    id: row.id,
    cells: row.cells
      .map((c) => ({ width: c.width, stack: c.stack ?? false, widgets: c.widgets.filter((k) => available.has(k)) }))
      .filter((c) => c.widgets.length > 0),
  })).filter((r) => r.cells.length > 0)

  const widgets = new Set<string>([...kpiKeys, ...rows.flatMap((r) => r.cells.flatMap((c) => c.widgets))])
  const rendered = OVERVIEW_WIDGETS.filter((w) => widgets.has(w.key))
  return {
    widgets,
    kpis: { mode, keys: kpiKeys },
    rows,
    needs: new Set(rendered.flatMap((w) => w.data)),
    usesPeriod: rendered.some((w) => 'usesPeriod' in w && w.usesPeriod),
  }
}

/** How many cards the key-figure strip draws (1 for the operational strip's three, handled by the page). */
export function kpiCardCount(plan: OverviewPlan): number {
  return plan.kpis.mode === 'today' ? 3 : plan.kpis.keys.length
}
