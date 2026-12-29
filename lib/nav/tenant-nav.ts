import { industriesWhere } from '@/lib/industries/config'
import { REPORT_PAGES } from '@/lib/reports/catalogue'
import {
  AlarmClock,
  Ban,
  BadgeCheck,
  BadgeIndianRupee,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  Calculator,
  CalendarRange,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChefHat,
  ClipboardList,
  Clock,
  Contact,
  CreditCard,
  Gauge,
  Globe,
  MessageSquare,
  HandCoins,
  Layers,
  LayoutDashboard,
  ListChecks,
  PiggyBank,
  Receipt,
  ScanLine,
  SlidersHorizontal,
  ShoppingBag,
  ShoppingCart,
  Tags,
  TrendingUp,
  Trophy,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import {
  canManageIncomingOrders,
  canManageWalkins,
  canViewCustomers,
  isManager,
  isOwner,
  type MemberRole,
} from '@/lib/auth/roles'

/**
 * The tenant dashboard's ONE navigation definition. The sidebar, the mobile
 * drawer, the breadcrumbs and the page-level section tabs all read from here —
 * add a page once and every surface agrees about it.
 *
 * The sidebar is deliberately flat: section headings, then links. Pages that
 * used to be nested under an expandable parent (Resources, Menu, Pricing,
 * Payroll) are ONE sidebar entry here, and their sibling pages are reached
 * through the tab strip (`SECTION_TABS`) shown at the top of the page.
 *
 * `can`, `industries` and `module` only decide what is WORTH SHOWING. Hiding an
 * entry is convenience, never security — every page re-checks the role, every
 * server action guards itself, and RLS guards the tables.
 */
export type NavItem = {
  href: string
  label: string
  icon: LucideIcon
  group: NavGroupId
  /** Role predicate. Omit for surfaces every member may reach. */
  can?: (role: MemberRole) => boolean
  /** Restrict to specific tenant industries. Omit for every industry. */
  industries?: string[]
  /** Plan module(s) the entry needs (e.g. 'module.expenses'); a list means every one of them. */
  module?: string | string[]
  /**
   * The id of a SECTION_TABS section this entry fronts. The entry is shown only
   * while at least one of that section's tabs is visible to the member, and
   * links to the first such tab, so a plan that includes one report still
   * reaches it from the sidebar and a plan with none sees no entry.
   */
  section?: string
  /** Extra path prefixes that keep this entry lit (the pages behind its tabs). */
  match?: string[]
}

export type NavGroupId =
  | 'dashboard'
  | 'booking'
  | 'kitchen'
  | 'configuration'
  | 'website'
  | 'billing'
  | 'catalog'
  | 'team'
  | 'settings'

/**
 * Display order of the sidebar sections. `dashboard` has no heading. A group with
 * `dropdown` is drawn as one expandable row (its `label` + icon) with the group's
 * pages nested underneath, instead of a heading over a flat list.
 */
// Derived from the industry registry (lib/industries/config.ts) so a new industry needs no edit here.
const RESTAURANT: string[] = industriesWhere((c) => c.nav.kitchen)
const BOOKING_INDUSTRIES: string[] = industriesWhere((c) => c.nav.bookingDropdown)

export const NAV_GROUPS: { id: NavGroupId; label: string; dropdown?: { icon: LucideIcon; industries?: string[] }; /** No heading — a lone entry (Dashboard, Website) shown as a plain link. */ bare?: boolean }[] = [
  // Dropdown, open by default: Overview (the landing page) plus the everyday money/people pages.
  { id: 'dashboard', label: 'Dashboard', dropdown: { icon: LayoutDashboard } },
  // Drawn as a dropdown only for the industries that run bookings on a floor/room; any other
  // industry still gets these pages, as a plain headed list.
  { id: 'booking', label: 'Booking Management', dropdown: { icon: CalendarRange, industries: BOOKING_INDUSTRIES } },
  { id: 'team', label: 'Employee Management', dropdown: { icon: Users } },
  // Dropdown for restaurants (the only industry that takes orders at a table); others get a plain list.
  { id: 'kitchen', label: 'Kitchen Management', dropdown: { icon: ChefHat, industries: RESTAURANT } },
  { id: 'website', label: 'Website Management' },
  { id: 'billing', label: 'Billing Management' },
  { id: 'catalog', label: 'Catalog' },
  { id: 'configuration', label: 'Configuration', dropdown: { icon: SlidersHorizontal } },
  { id: 'settings', label: 'Settings' },
]

/** Every restaurant-less industry — `industries` is an allowlist, not a denylist (db/schema.ts tenantIndustry). */
const NON_RESTAURANT: string[] = industriesWhere((c) => c.nav.walkinSessions)

export const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: Gauge, group: 'dashboard' },
  { href: '/dashboard/customers', label: 'Customers', icon: Contact, group: 'dashboard', can: canViewCustomers, module: 'customers.basic_list' },
  { href: '/dashboard/reports', label: 'Reports', icon: BarChart3, group: 'dashboard', can: isManager, section: 'reports', match: ['/dashboard/reports'] },
  { href: '/dashboard/expenses', label: 'Expenses', icon: Wallet, group: 'dashboard', can: isManager, module: 'module.expenses' },
  { href: '/dashboard/income', label: 'Other Income', icon: PiggyBank, group: 'dashboard', can: isManager, module: 'module.other_income' },

  // ── Booking Management ──────────────────────────────────────────────────
  { href: '/dashboard/bookings', label: 'Bookings', icon: CalendarDays, group: 'booking', module: 'module.bookings' },
  { href: '/dashboard/sessions', label: 'Sessions', icon: AlarmClock, group: 'booking', can: canManageWalkins, industries: NON_RESTAURANT, module: 'module.sessions' },
  { href: '/dashboard/settings/resources', label: 'Resources', icon: Boxes, group: 'booking', can: isManager, match: ['/dashboard/settings/resources'], module: 'module.resources' },
  { href: '/dashboard/bookings/scan', label: 'Check-in Scan', icon: ScanLine, group: 'booking', module: 'module.checkin_scan' },

  // ── Kitchen Management ──────────────────────────────────────────────────
  // Orders are taken from the Tables page (a dialog per table), so Take Order opens it.
  { href: '/dashboard/menu', label: 'Menu', icon: UtensilsCrossed, group: 'kitchen', can: isManager, match: ['/dashboard/menu'], module: 'module.menu' },
  { href: '/dashboard/kitchen', label: 'Kitchen', icon: ChefHat, group: 'kitchen', module: 'module.kitchen' },
  { href: '/dashboard/orders/incoming', label: 'Incoming Orders', icon: Bell, group: 'kitchen', can: canManageIncomingOrders, module: 'module.incoming_orders' },
  { href: '/dashboard/floor', label: 'Take Order', icon: ClipboardList, group: 'kitchen', industries: RESTAURANT, module: 'module.take_order' },
  { href: '/dashboard/reservations', label: 'Reservations', icon: CalendarClock, group: 'kitchen', can: canManageWalkins, industries: RESTAURANT, module: 'module.table_reservations' },
  { href: '/dashboard/settings/tips', label: 'Tip Payouts', icon: HandCoins, group: 'kitchen', can: isManager, industries: RESTAURANT, module: 'module.tips' },
  { href: '/dashboard/orders/takeaway', label: 'Takeaway & Delivery', icon: ShoppingBag, group: 'kitchen', can: canManageWalkins, industries: RESTAURANT, module: 'module.takeaway_delivery' },

  // ── Configuration ───────────────────────────────────────────────────────
  {
    href: '/dashboard/settings/tax-rates',
    label: 'Pricing & Offers',
    icon: Tags,
    group: 'configuration',
    can: isManager,
    match: ['/dashboard/settings/pricing', '/dashboard/settings/tax-rates', '/dashboard/settings/happy-hours', '/dashboard/settings/promo-codes', '/dashboard/settings/loyalty'],
    // Four independent features; the entry shows while any of them is included.
    section: 'pricing',
  },
  { href: '/dashboard/settings/hours', label: 'Working Hours', icon: Clock, group: 'configuration', can: isManager, module: 'module.working_hours' },
  { href: '/dashboard/settings/business', label: 'Business Profile', icon: Building2, group: 'configuration', can: isOwner },
  { href: '/dashboard/settings/memberships', label: 'Memberships', icon: BadgeCheck, group: 'configuration', can: isManager, module: 'module.memberships' },
  { href: '/dashboard/settings/events', label: 'Events', icon: Trophy, group: 'configuration', can: isManager, module: 'module.events' },
  { href: '/dashboard/settings/payments', label: 'Payments', icon: CreditCard, group: 'configuration', can: isManager, module: 'module.payments_setup' },
  // ── Settings ────────────────────────────────────────────────────────────
  // Booking message credits + on/off switch (M42) — manager/owner; the page and
  // actions re-check the role, RLS guards the tables.
  { href: '/dashboard/settings/messaging', label: 'Messaging', icon: MessageSquare, group: 'configuration', can: isManager, module: 'module.messaging' },
  // What this business pays ARENA OS — kept visibly apart from "Payments" (the venue's own gateway).
  { href: '/dashboard/settings/billing', label: 'Billing', icon: BadgeIndianRupee, group: 'configuration', can: isOwner },

  // ── Website — its own entry below Configuration ─────────────────────────
  { href: '/dashboard/settings/website', label: 'Website', icon: Globe, group: 'website', can: isManager, module: 'module.website' },

  // ── Billing Management ──────────────────────────────────────────────────
  // Counter orders are rung up from the Bookings page (the "Counter order" button), so this route just
  // redirects there. Same gate as that button (counterOrdersAvailable): non-restaurant venues, walk-in
  // roles, plan module. Every nav href is unique, hence the redirect route rather than a second link.
  { href: '/dashboard/counter-order', label: 'Counter Order', icon: ShoppingCart, group: 'billing', can: canManageWalkins, industries: NON_RESTAURANT, module: 'module.counter_orders' },
  { href: '/dashboard/inventory', label: 'Inventory', icon: Layers, group: 'billing', can: isManager, module: 'module.inventory' },

  // ── Operations ──────────────────────────────────────────────────────────
  { href: '/dashboard/orders/void-requests', label: 'Void/Comp Requests', icon: Ban, group: 'kitchen', can: isManager, industries: RESTAURANT, module: 'module.void_requests' },

  // ── Catalog ─────────────────────────────────────────────────────────────

  // ── Customers ──────────────────────────────────────────────────

  // ── Team ────────────────────────────────────────────────────────────────
  { href: '/dashboard/settings/team', label: 'Staff', icon: UserCog, group: 'team', can: isManager, module: 'module.staff' },
  { href: '/dashboard/attendance', label: 'Attendance', icon: CalendarCheck, group: 'team', module: 'module.attendance' },
  { href: '/dashboard/roster', label: 'Roster', icon: CalendarClock, group: 'team', module: 'module.roster' },
  { href: '/dashboard/tasks', label: 'Tasks', icon: ListChecks, group: 'team', module: 'module.tasks' },
  // payslips_self_select RLS scopes this to the viewer's own payslips; owner/manager see everyone's.
  { href: '/dashboard/payslips', label: 'My Payslips', icon: Receipt, group: 'team' },
  { href: '/dashboard/performance', label: 'Performance', icon: TrendingUp, group: 'team', can: isManager, module: 'module.performance' },
  // Owner-only: compensation is more sensitive than general staff management.
  { href: '/dashboard/settings/payroll/salary-structures', label: 'Payroll', icon: Calculator, group: 'team', can: isOwner, match: ['/dashboard/settings/payroll'], module: 'module.payroll' },

  // ── Finance ─────────────────────────────────────────────────────────────

  // ── Reports & Insights ──────────────────────────────────────────────────
  // One entry; the report pages are reached through the tab strip (SECTION_TABS 'reports').

]

export type NavContext = {
  role: MemberRole
  industry: string
  /** Plan modules the workspace is granted. */
  enabledModules: string[]
}

type Gated = Pick<NavItem, 'can' | 'industries' | 'module'>

function visible(entry: Gated, { role, industry, enabledModules }: NavContext) {
  return (
    (!entry.can || entry.can(role)) &&
    (!entry.industries || entry.industries.includes(industry)) &&
    (!entry.module || [entry.module].flat().every((m) => enabledModules.includes(m)))
  )
}

/** The visible tabs of one section, in order. */
function visibleTabs(sectionId: string, ctx: NavContext): SectionTab[] {
  return (SECTION_TABS.find((s) => s.id === sectionId)?.tabs ?? []).filter((t) => visible(t, ctx))
}

/** The first tab of a section this member can reach, or null when none. */
export function firstSectionTab(sectionId: string, ctx: NavContext): SectionTab | null {
  return visibleTabs(sectionId, ctx)[0] ?? null
}

/** Sidebar sections for this member, in display order, empty sections dropped. */
export function visibleNavGroups(ctx: NavContext) {
  const items = NAV_ITEMS.flatMap((i) => {
    if (!visible(i, ctx)) return []
    if (!i.section) return [i]
    // A section entry stands for its tabs: hidden when none is available, and
    // pointing at the first one that is.
    const first = visibleTabs(i.section, ctx)[0]
    return first ? [{ ...i, href: first.href, match: [...(i.match ?? []), i.href] }] : []
  })
  return NAV_GROUPS.map((g) => ({
    ...g,
    // A dropdown limited to some industries falls back to a plain headed list for the rest.
    dropdown: g.dropdown && (!g.dropdown.industries || g.dropdown.industries.includes(ctx.industry)) ? g.dropdown : undefined,
    items: items.filter((i) => i.group === g.id),
  })).filter((g) => g.items.length > 0)
}

function matchesPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + '/')
}

/**
 * The ONE entry the sidebar highlights: the LONGEST matching prefix across the
 * entries this member can see. Some entries are prefixes of their siblings
 * (/reports vs /reports/pnl, /bookings vs /bookings/scan) — longest match keeps
 * exactly one lit, while a detail route (/customers/<id>) still falls back to
 * its parent because nothing longer matches it.
 */
export function resolveActiveItem(pathname: string, items: NavItem[]): NavItem | null {
  let best: NavItem | null = null
  let bestLen = -1
  for (const item of items) {
    for (const prefix of [item.href, ...(item.match ?? [])]) {
      // Every dashboard page lives under /dashboard, so Dashboard only owns the exact route.
      const hit = prefix === '/dashboard' ? pathname === prefix : matchesPrefix(pathname, prefix)
      if (hit && prefix.length > bestLen) {
        best = item
        bestLen = prefix.length
      }
    }
  }
  return best
}

// ── Page-level section tabs ───────────────────────────────────────────────

export type SectionTab = {
  href: string
  label: string
  can?: (role: MemberRole) => boolean
  industries?: string[]
  /** Plan module(s) the tab needs; a list means every one of them. */
  module?: string | string[]
}

/**
 * Pages that belong together but are NOT separate sidebar entries. The sidebar
 * links to the first tab; the tab strip (rendered once by the shell) moves
 * between them. Keeps the sidebar one level deep without hiding any page.
 */
export const SECTION_TABS: { id: string; label: string; tabs: SectionTab[] }[] = [
  {
    id: 'resources',
    label: 'Resources',
    tabs: [
      { href: '/dashboard/settings/resources/types', label: 'Resource types' },
      { href: '/dashboard/settings/resources/units', label: 'Resources' },
    ],
  },
  {
    id: 'menu',
    label: 'Menu',
    tabs: [
      { href: '/dashboard/menu/categories', label: 'Categories' },
      { href: '/dashboard/menu/items', label: 'Items' },
      { href: '/dashboard/menu/modifiers', label: 'Modifiers', industries: RESTAURANT },
    ],
  },
  {
    id: 'pricing',
    label: 'Pricing & Offers',
    tabs: [
      { href: '/dashboard/settings/tax-rates', label: 'Tax rates', module: 'pricing.tax_rates' },
      { href: '/dashboard/settings/happy-hours', label: 'Happy hours', module: 'pricing.happy_hours' },
      { href: '/dashboard/settings/promo-codes', label: 'Promo codes', module: 'pricing.promo_codes' },
      { href: '/dashboard/settings/loyalty', label: 'Loyalty', module: 'customers.loyalty' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    tabs: [
      // One tab per report, each gated by its own plan feature (lib/reports/catalogue.ts).
      ...REPORT_PAGES.flatMap((r): SectionTab[] => {
        const tab: SectionTab = { href: r.href, label: r.label, module: r.key }
        if (r.key === 'reports.restaurant') {
          return [{ ...tab, industries: RESTAURANT }, { href: '/dashboard/reports/tips', label: 'Tips', industries: RESTAURANT, module: 'module.tips' }]
        }
        return [tab]
      }),
    ],
  },
  {
    id: 'payroll',
    label: 'Payroll',
    tabs: [
      { href: '/dashboard/settings/payroll/salary-structures', label: 'Salary structures' },
      { href: '/dashboard/settings/payroll/advances', label: 'Advances & loans' },
      { href: '/dashboard/settings/payroll/runs', label: 'Payroll runs' },
    ],
  },
]

/** The tab strip for `pathname`, or null when the page isn't part of a tabbed section. */
export function sectionTabsFor(pathname: string, ctx: NavContext) {
  const section = SECTION_TABS.find((s) => s.tabs.some((t) => matchesPrefix(pathname, t.href)))
  if (!section) return null
  const tabs = section.tabs.filter((t) => visible(t, ctx))
  if (tabs.length < 2) return null
  return { id: section.id, label: section.label, tabs: tabs.map(({ href, label }) => ({ href, label })) }
}

// ── Breadcrumbs ───────────────────────────────────────────────────────────

export type Crumb = { label: string; href?: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const titleCase = (s: string) => s.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

/**
 * Dashboard › Section › Page › Detail, derived from the nav config. Resolved
 * against the FULL item list (not role-filtered) so a page a member reached by
 * a direct link still gets sensible crumbs.
 */
export function breadcrumbsFor(pathname: string): Crumb[] {
  const root: Crumb = { label: 'Dashboard', href: '/dashboard' }
  if (pathname === '/dashboard') return [{ label: 'Dashboard' }]

  const item = resolveActiveItem(pathname, NAV_ITEMS)
  const group = item ? NAV_GROUPS.find((g) => g.id === item.group) : null
  const crumbs: Crumb[] = [root]
  if (group && !group.bare && group.id !== 'dashboard') crumbs.push({ label: group.label })

  // A tabbed section is its own crumb (Menu › Items), the tab being the page.
  const section = SECTION_TABS.find((s) => s.tabs.some((t) => matchesPrefix(pathname, t.href)))
  // Longest match: /dashboard/reports is a prefix of every other report tab.
  const tab = section?.tabs
    .filter((t) => matchesPrefix(pathname, t.href))
    .sort((x, y) => y.href.length - x.href.length)[0]
  const base = tab?.href ?? item?.href ?? ''
  if (section && tab) {
    crumbs.push({ label: section.label, href: section.tabs[0].href }, { label: tab.label, href: tab.href })
  } else if (item) {
    crumbs.push({ label: item.label, href: item.href })
  }

  if (base && pathname.length > base.length) {
    const rest = pathname.slice(base.length).split('/').filter(Boolean)
    let href = base
    for (const seg of rest) {
      href += '/' + seg
      crumbs.push({ label: UUID.test(seg) ? 'Details' : titleCase(seg), href })
    }
  } else if (!item) {
    // Dashboard is already the root crumb, so skip the leading /dashboard segment.
    let href = '/dashboard'
    for (const seg of pathname.split('/').filter(Boolean).slice(1)) {
      href += '/' + seg
      crumbs.push({ label: UUID.test(seg) ? 'Details' : titleCase(seg), href })
    }
  }

  // The last crumb is the current page — never a link.
  const last = crumbs[crumbs.length - 1]
  crumbs[crumbs.length - 1] = { label: last.label }
  return crumbs
}

/** Every plan module a nav entry or section tab depends on — what the layout must resolve into `enabledModules`. */
export const NAV_MODULE_KEYS: string[] = [
  ...new Set([...NAV_ITEMS, ...SECTION_TABS.flatMap((s) => s.tabs)].flatMap((i) => (i.module ? [i.module].flat() : []))),
]
