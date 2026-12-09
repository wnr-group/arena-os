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
  Scale,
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
  /** Plan module the entry needs (e.g. 'module.expenses'). */
  module?: string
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

/** Display order of the sidebar sections. `dashboard` has no heading. */
export const NAV_GROUPS: { id: NavGroupId; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'frontdesk', label: 'Operations' },
  { id: 'catalog', label: 'Catalog' },
  { id: 'customers', label: 'Customers & Offers' },
  { id: 'team', label: 'Team' },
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
  { href: '/bookings', label: 'Bookings', icon: CalendarDays, group: 'frontdesk' },
  { href: '/sessions', label: 'Sessions', icon: AlarmClock, group: 'frontdesk', can: canManageWalkins, industries: NON_RESTAURANT },
  { href: '/floor', label: 'Tables', icon: Armchair, group: 'frontdesk', industries: RESTAURANT },
  { href: '/reservations', label: 'Reservations', icon: CalendarClock, group: 'frontdesk', can: canManageWalkins, industries: RESTAURANT },
  { href: '/waitlist', label: 'Waitlist', icon: ListOrdered, group: 'frontdesk', can: canManageWalkins, industries: RESTAURANT },
  { href: '/orders/takeaway', label: 'Takeaway & Delivery', icon: ShoppingBag, group: 'frontdesk', can: canManageWalkins, industries: RESTAURANT },
  { href: '/orders/incoming', label: 'Incoming Orders', icon: Bell, group: 'frontdesk', can: canManageIncomingOrders },
  { href: '/orders/void-requests', label: 'Void/Comp Requests', icon: Ban, group: 'frontdesk', can: isManager, industries: RESTAURANT },
  { href: '/bookings/scan', label: 'Check-in Scan', icon: ScanLine, group: 'frontdesk' },
  { href: '/kitchen', label: 'Kitchen', icon: ChefHat, group: 'frontdesk' },

  // ── Catalog ─────────────────────────────────────────────────────────────
  { href: '/settings/resources', label: 'Resources', icon: Boxes, group: 'catalog', can: isManager, match: ['/settings/resources'] },
  { href: '/menu', label: 'Menu', icon: UtensilsCrossed, group: 'catalog', can: isManager, match: ['/menu'] },
  { href: '/inventory', label: 'Inventory', icon: Layers, group: 'catalog', can: isManager },
  { href: '/settings/memberships', label: 'Memberships', icon: BadgeCheck, group: 'catalog', can: isManager },
  { href: '/settings/events', label: 'Events', icon: Trophy, group: 'catalog', can: isManager },

  // ── Customers & Offers ──────────────────────────────────────────────────
  { href: '/customers', label: 'Customers', icon: Contact, group: 'customers', can: canViewCustomers },
  {
    href: '/settings/tax-rates',
    label: 'Pricing & Offers',
    icon: Tags,
    group: 'customers',
    can: isManager,
    match: ['/settings/pricing', '/settings/tax-rates', '/settings/happy-hours', '/settings/promo-codes', '/settings/loyalty'],
  },

  // ── Team ────────────────────────────────────────────────────────────────
  { href: '/settings/team', label: 'Staff', icon: UserCog, group: 'team', can: isManager },
  { href: '/attendance', label: 'Attendance', icon: CalendarCheck, group: 'team' },
  { href: '/roster', label: 'Roster', icon: CalendarClock, group: 'team' },
  { href: '/tasks', label: 'Tasks', icon: ListChecks, group: 'team' },
  // payslips_self_select RLS scopes this to the viewer's own payslips; owner/manager see everyone's.
  { href: '/payslips', label: 'My Payslips', icon: Receipt, group: 'team' },
  { href: '/performance', label: 'Performance', icon: TrendingUp, group: 'team', can: isManager },

  // ── Finance ─────────────────────────────────────────────────────────────
  { href: '/expenses', label: 'Expenses', icon: Wallet, group: 'finance', can: isManager, module: 'module.expenses' },
  { href: '/income', label: 'Other Income', icon: PiggyBank, group: 'finance', can: isManager, module: 'module.expenses' },
  // Owner-only: compensation is more sensitive than general staff management.
  { href: '/settings/payroll/salary-structures', label: 'Payroll', icon: Calculator, group: 'finance', can: isOwner, match: ['/settings/payroll'] },

  // ── Reports & Insights ──────────────────────────────────────────────────
  { href: '/reports', label: 'Revenue & Bookings', icon: BarChart3, group: 'reports', can: isManager },
  { href: '/reports/sales', label: 'Food & Memberships', icon: UtensilsCrossed, group: 'reports', can: isManager },
  { href: '/reports/restaurant', label: 'Restaurant', icon: Armchair, group: 'reports', can: isManager, industries: RESTAURANT },
  { href: '/reports/tips', label: 'Tips', icon: HandCoins, group: 'reports', can: isManager, industries: RESTAURANT },
  { href: '/reports/pnl', label: 'Profit & Loss', icon: Scale, group: 'reports', can: isManager },
  { href: '/reports/events', label: 'Event Report', icon: CalendarDays, group: 'reports', can: isManager },
  { href: '/reports/employees', label: 'Employee Report', icon: Users, group: 'reports', can: isManager },
  { href: '/reports/payroll', label: 'Payroll Cost', icon: Calculator, group: 'reports', can: isManager },

  // ── Settings ────────────────────────────────────────────────────────────
  { href: '/settings/business', label: 'Business Profile', icon: Building2, group: 'settings', can: isOwner },
  { href: '/settings/hours', label: 'Working Hours', icon: Clock, group: 'settings', can: isManager },
  { href: '/settings/payments', label: 'Payments', icon: CreditCard, group: 'settings', can: isManager },
  // Booking message credits + on/off switch (M42) — manager/owner; the page and
  // actions re-check the role, RLS guards the tables.
  { href: '/settings/messaging', label: 'Messaging', icon: MessageSquare, group: 'settings', can: isManager },
  { href: '/settings/website', label: 'Website', icon: Globe, group: 'settings', can: isManager },
  { href: '/settings/sections', label: 'Floor Sections', icon: Layers, group: 'settings', can: isManager, industries: RESTAURANT },
  { href: '/settings/takeaway-delivery', label: 'Takeaway Settings', icon: ShoppingBag, group: 'settings', can: isManager, industries: RESTAURANT },
  { href: '/settings/tips', label: 'Tip Payouts', icon: HandCoins, group: 'settings', can: isManager, industries: RESTAURANT },
  // What this business pays ARENA OS — kept visibly apart from "Payments" (the venue's own gateway).
  { href: '/settings/billing', label: 'Billing', icon: BadgeIndianRupee, group: 'settings', can: isOwner },
]

export type NavContext = {
  role: MemberRole
  industry: string
  /** Plan modules the workspace is granted. */
  enabledModules: string[]
}

type Gated = Pick<NavItem, 'can' | 'industries'> & { module?: string }

function visible(entry: Gated, { role, industry, enabledModules }: NavContext) {
  return (
    (!entry.can || entry.can(role)) &&
    (!entry.industries || entry.industries.includes(industry)) &&
    (!entry.module || enabledModules.includes(entry.module))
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
      if (matchesPrefix(pathname, prefix) && prefix.length > bestLen) {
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
      { href: '/settings/resources/types', label: 'Resource types' },
      { href: '/settings/resources/units', label: 'Resources' },
    ],
  },
  {
    id: 'menu',
    label: 'Menu',
    tabs: [
      { href: '/menu/categories', label: 'Categories' },
      { href: '/menu/items', label: 'Items' },
      { href: '/menu/modifiers', label: 'Modifiers', industries: RESTAURANT },
    ],
  },
  {
    id: 'pricing',
    label: 'Pricing & Offers',
    tabs: [
      { href: '/settings/tax-rates', label: 'Tax rates' },
      { href: '/settings/happy-hours', label: 'Happy hours' },
      { href: '/settings/promo-codes', label: 'Promo codes' },
      { href: '/settings/loyalty', label: 'Loyalty' },
    ],
  },
  {
    id: 'payroll',
    label: 'Payroll',
    tabs: [
      { href: '/settings/payroll/salary-structures', label: 'Salary structures' },
      { href: '/settings/payroll/advances', label: 'Advances & loans' },
      { href: '/settings/payroll/runs', label: 'Payroll runs' },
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
  const tab = section?.tabs.find((t) => matchesPrefix(pathname, t.href))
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
    let href = ''
    for (const seg of pathname.split('/').filter(Boolean)) {
      href += '/' + seg
      crumbs.push({ label: UUID.test(seg) ? 'Details' : titleCase(seg), href })
    }
  }

  // The last crumb is the current page — never a link.
  const last = crumbs[crumbs.length - 1]
  crumbs[crumbs.length - 1] = { label: last.label }
  return crumbs
}
