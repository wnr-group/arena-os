import {
  AlarmClock,
  Armchair,
  Ban,
  BadgeCheck,
  BadgeIndianRupee,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChefHat,
  Clock,
  Contact,
  CreditCard,
  Globe,
  MessageSquare,
  HandCoins,
  Layers,
  LayoutDashboard,
  ListChecks,
  ListOrdered,
  PiggyBank,
  Receipt,
  ScanLine,
  ShoppingBag,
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
  /** Extra path prefixes that keep this entry lit (the pages behind its tabs). */
  match?: string[]
}

export type NavGroupId =
  | 'dashboard'
  | 'frontdesk'
  | 'catalog'
  | 'customers'
  | 'team'
  | 'finance'
  | 'reports'
  | 'settings'

/**
 * Display order of the sidebar sections. `dashboard` has no heading. A group with
 * `dropdown` is drawn as one expandable row (its `label` + icon) with the group's
 * pages nested underneath, instead of a heading over a flat list.
 */
export const NAV_GROUPS: { id: NavGroupId; label: string; dropdown?: { icon: LucideIcon } }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'frontdesk', label: 'Operations' },
  { id: 'catalog', label: 'Catalog' },
  { id: 'customers', label: 'Customers & Offers' },
  { id: 'team', label: 'Employee', dropdown: { icon: Users } },
  { id: 'finance', label: 'Finance' },
  { id: 'reports', label: 'Reports & Insights' },
  { id: 'settings', label: 'Settings' },
]

/** Every restaurant-less industry — `industries` is an allowlist, not a denylist (db/schema.ts tenantIndustry). */
const NON_RESTAURANT = ['gaming_cafe', 'recording_studio', 'podcast_studio', 'dance_studio', 'vr_centre', 'other']
const RESTAURANT = ['restaurant']

export const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, group: 'dashboard' },

  // ── Operations ──────────────────────────────────────────────────────────
  { href: '/dashboard/bookings', label: 'Bookings', icon: CalendarDays, group: 'frontdesk' },
  { href: '/dashboard/sessions', label: 'Sessions', icon: AlarmClock, group: 'frontdesk', can: canManageWalkins, industries: NON_RESTAURANT },
  { href: '/dashboard/floor', label: 'Tables', icon: Armchair, group: 'frontdesk', industries: RESTAURANT },
  { href: '/dashboard/reservations', label: 'Reservations', icon: CalendarClock, group: 'frontdesk', can: canManageWalkins, industries: RESTAURANT, module: 'module.table_reservations' },
  { href: '/dashboard/waitlist', label: 'Waitlist', icon: ListOrdered, group: 'frontdesk', can: canManageWalkins, industries: RESTAURANT, module: 'module.waitlist' },
  { href: '/dashboard/orders/takeaway', label: 'Takeaway & Delivery', icon: ShoppingBag, group: 'frontdesk', can: canManageWalkins, industries: RESTAURANT, module: 'module.takeaway_delivery' },
  { href: '/dashboard/orders/incoming', label: 'Incoming Orders', icon: Bell, group: 'frontdesk', can: canManageIncomingOrders },
  { href: '/dashboard/orders/void-requests', label: 'Void/Comp Requests', icon: Ban, group: 'frontdesk', can: isManager, industries: RESTAURANT },
  { href: '/dashboard/bookings/scan', label: 'Check-in Scan', icon: ScanLine, group: 'frontdesk' },
  { href: '/dashboard/kitchen', label: 'Kitchen', icon: ChefHat, group: 'frontdesk' },

  // ── Catalog ─────────────────────────────────────────────────────────────
  { href: '/dashboard/settings/resources', label: 'Resources', icon: Boxes, group: 'catalog', can: isManager, match: ['/dashboard/settings/resources'] },
  { href: '/dashboard/menu', label: 'Menu', icon: UtensilsCrossed, group: 'catalog', can: isManager, match: ['/dashboard/menu'] },
  { href: '/dashboard/inventory', label: 'Inventory', icon: Layers, group: 'catalog', can: isManager, module: 'module.inventory' },
  { href: '/dashboard/settings/memberships', label: 'Memberships', icon: BadgeCheck, group: 'catalog', can: isManager },
  { href: '/dashboard/settings/events', label: 'Events', icon: Trophy, group: 'catalog', can: isManager, module: 'module.events' },

  // ── Customers & Offers ──────────────────────────────────────────────────
  { href: '/dashboard/customers', label: 'Customers', icon: Contact, group: 'customers', can: canViewCustomers },
  {
    href: '/dashboard/settings/tax-rates',
    label: 'Pricing & Offers',
    icon: Tags,
    group: 'customers',
    can: isManager,
    match: ['/dashboard/settings/pricing', '/dashboard/settings/tax-rates', '/dashboard/settings/happy-hours', '/dashboard/settings/promo-codes', '/dashboard/settings/loyalty'],
  },

  // ── Team ────────────────────────────────────────────────────────────────
  { href: '/dashboard/settings/team', label: 'Staff', icon: UserCog, group: 'team', can: isManager },
  { href: '/dashboard/attendance', label: 'Attendance', icon: CalendarCheck, group: 'team' },
  { href: '/dashboard/roster', label: 'Roster', icon: CalendarClock, group: 'team' },
  { href: '/dashboard/tasks', label: 'Tasks', icon: ListChecks, group: 'team' },
  // payslips_self_select RLS scopes this to the viewer's own payslips; owner/manager see everyone's.
  { href: '/dashboard/payslips', label: 'My Payslips', icon: Receipt, group: 'team' },
  { href: '/dashboard/performance', label: 'Performance', icon: TrendingUp, group: 'team', can: isManager },

  // ── Finance ─────────────────────────────────────────────────────────────
  { href: '/dashboard/expenses', label: 'Expenses', icon: Wallet, group: 'finance', can: isManager, module: 'module.expenses' },
  { href: '/dashboard/income', label: 'Other Income', icon: PiggyBank, group: 'finance', can: isManager, module: 'module.expenses' },
  // Owner-only: compensation is more sensitive than general staff management.
  { href: '/dashboard/settings/payroll/salary-structures', label: 'Payroll', icon: Calculator, group: 'finance', can: isOwner, match: ['/dashboard/settings/payroll'], module: 'module.payroll' },

  // ── Reports & Insights ──────────────────────────────────────────────────
  // One entry; the report pages are reached through the tab strip (SECTION_TABS 'reports').
  { href: '/dashboard/reports', label: 'Reports', icon: BarChart3, group: 'reports', can: isManager },

  // ── Settings ────────────────────────────────────────────────────────────
  { href: '/dashboard/settings/business', label: 'Business Profile', icon: Building2, group: 'settings', can: isOwner },
  { href: '/dashboard/settings/hours', label: 'Working Hours', icon: Clock, group: 'settings', can: isManager },
  { href: '/dashboard/settings/payments', label: 'Payments', icon: CreditCard, group: 'settings', can: isManager },
  // Booking message credits + on/off switch (M42) — manager/owner; the page and
  // actions re-check the role, RLS guards the tables.
  { href: '/dashboard/settings/messaging', label: 'Messaging', icon: MessageSquare, group: 'settings', can: isManager },
  { href: '/dashboard/settings/website', label: 'Website', icon: Globe, group: 'settings', can: isManager },
  { href: '/dashboard/settings/sections', label: 'Floor Sections', icon: Layers, group: 'settings', can: isManager, industries: RESTAURANT, module: 'module.floor_sections' },
  { href: '/dashboard/settings/takeaway-delivery', label: 'Takeaway Settings', icon: ShoppingBag, group: 'settings', can: isManager, industries: RESTAURANT, module: 'module.takeaway_delivery' },
  { href: '/dashboard/settings/tips', label: 'Tip Payouts', icon: HandCoins, group: 'settings', can: isManager, industries: RESTAURANT, module: 'module.tips' },
  // What this business pays ARENA OS — kept visibly apart from "Payments" (the venue's own gateway).
  { href: '/dashboard/settings/billing', label: 'Billing', icon: BadgeIndianRupee, group: 'settings', can: isOwner },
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

/** Sidebar sections for this member, in display order, empty sections dropped. */
export function visibleNavGroups(ctx: NavContext) {
  const items = NAV_ITEMS.filter((i) => visible(i, ctx))
  return NAV_GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.id) })).filter((g) => g.items.length > 0)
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
      // Every dashboard page lives under /dashboard, so Overview only owns the exact route.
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
      { href: '/dashboard/settings/tax-rates', label: 'Tax rates' },
      { href: '/dashboard/settings/happy-hours', label: 'Happy hours' },
      { href: '/dashboard/settings/promo-codes', label: 'Promo codes' },
      { href: '/dashboard/settings/loyalty', label: 'Loyalty' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    tabs: [
      { href: '/dashboard/reports', label: 'Revenue & bookings' },
      { href: '/dashboard/reports/sales', label: 'Food & memberships' },
      { href: '/dashboard/reports/restaurant', label: 'Restaurant', industries: RESTAURANT },
      { href: '/dashboard/reports/tips', label: 'Tips', industries: RESTAURANT, module: 'module.tips' },
      { href: '/dashboard/reports/pnl', label: 'Profit & loss' },
      { href: '/dashboard/reports/employees', label: 'Employees' },
      { href: '/dashboard/reports/payroll', label: 'Payroll cost' },
      { href: '/dashboard/reports/events', label: 'Events', module: 'module.events' },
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
 * Overview › Section › Page › Detail, derived from the nav config. Resolved
 * against the FULL item list (not role-filtered) so a page a member reached by
 * a direct link still gets sensible crumbs.
 */
export function breadcrumbsFor(pathname: string): Crumb[] {
  const root: Crumb = { label: 'Overview', href: '/dashboard' }
  if (pathname === '/dashboard') return [{ label: 'Overview' }]

  const item = resolveActiveItem(pathname, NAV_ITEMS)
  const group = item ? NAV_GROUPS.find((g) => g.id === item.group) : null
  const crumbs: Crumb[] = [root]
  if (group && group.id !== 'dashboard') crumbs.push({ label: group.label })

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
    // Overview is already the root crumb, so skip the leading /dashboard segment.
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
