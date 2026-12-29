import assert from 'node:assert/strict'
import { REPORT_PAGES, REPORT_KEYS } from '../lib/reports/catalogue'
import {
  NAV_ITEMS,
  NAV_MODULE_KEYS,
  breadcrumbsFor,
  resolveActiveItem,
  sectionTabsFor,
  visibleNavGroups,
  type NavContext,
} from '../lib/nav/tenant-nav'

// The 13 modules that were plan-gated before the sidebar became selectable: still off unless a test grants them.
const ORIGINALLY_GATED = ['module.payroll', 'module.expenses', 'module.other_income', 'module.events', 'reports.events', 'module.kitchen_display', 'module.printing', 'module.table_reservations', 'module.waitlist', 'module.floor_sections', 'module.inventory', 'module.tips', 'module.takeaway_delivery', 'module.counter_orders']
// Everything else in the sidebar is on by default, so those tests keep asserting role/industry rules.
const DEFAULT_ON = NAV_MODULE_KEYS.filter((k) => !ORIGINALLY_GATED.includes(k))
const ctx = (role: NavContext['role'], industry = 'gaming_cafe', enabledModules: string[] = []): NavContext => ({ role, industry, enabledModules: [...new Set([...DEFAULT_ON, ...enabledModules])] })
// A workspace whose plan grants exactly these modules.
const ctxOnly = (role: NavContext['role'], modules: string[], industry = 'gaming_cafe'): NavContext => ({ role, industry, enabledModules: modules })
const hrefs = (c: NavContext) => visibleNavGroups(c).flatMap((g) => g.items.map((i) => i.href))

// One level only: every entry is a plain link — no children field exists.
assert.ok(NAV_ITEMS.every((i) => !('children' in i)))
// No duplicate hrefs.
assert.equal(new Set(NAV_ITEMS.map((i) => i.href)).size, NAV_ITEMS.length)

// Role gating.
const owner = hrefs(ctx('owner', 'gaming_cafe', ['module.expenses', 'module.payroll']))
assert.ok(owner.includes('/dashboard/settings/billing') && owner.includes('/dashboard/settings/payroll/salary-structures') && owner.includes('/dashboard/expenses'))
const manager = hrefs(ctx('manager'))
assert.ok(!manager.includes('/dashboard/settings/billing') && !manager.includes('/dashboard/settings/business') && manager.includes('/dashboard/reports'))
assert.ok(!manager.includes('/dashboard/expenses'), 'plan module hides Expenses')

// The Dashboard group: Reports, Expenses and Other Income are manager-only, whatever the plan grants.
const dashboardLabels = (c: NavContext) => visibleNavGroups(c).find((g) => g.id === 'dashboard')?.items.map((i) => i.label) ?? []
const MANAGER_ONLY = ['Reports', 'Expenses', 'Other Income']
const nonManagerRoles = ['cashier', 'receptionist', 'floor_staff', 'kitchen_staff'] as NavContext['role'][]
for (const role of nonManagerRoles) {
  const labels = dashboardLabels(ctx(role, 'gaming_cafe', NAV_MODULE_KEYS))
  assert.ok(labels.includes('Overview'), `${role} still sees Overview`)
  for (const l of MANAGER_ONLY) assert.ok(!labels.includes(l), `${role} must not see ${l} in the Dashboard group`)
  const direct = hrefs(ctx(role, 'gaming_cafe', NAV_MODULE_KEYS))
  for (const h of ['/dashboard/reports', '/dashboard/expenses', '/dashboard/income']) assert.ok(!direct.includes(h), `${role} must not get ${h}`)
}
for (const role of ['owner', 'manager'] as NavContext['role'][]) {
  const labels = dashboardLabels(ctx(role, 'gaming_cafe', NAV_MODULE_KEYS))
  for (const l of MANAGER_ONLY) assert.ok(labels.includes(l), `${role} sees ${l} when the plan grants it`)
  assert.ok(dashboardLabels(ctx(role)).includes('Reports') && !dashboardLabels(ctx(role)).includes('Expenses'), `${role}: Reports on every plan, Expenses/Other Income need the module`)
}

// Plan gating: a workspace with no modules sees none of the plan-gated entries.
const none = hrefs(ctx('owner', 'restaurant'))
for (const h of ['/dashboard/reservations', '/dashboard/orders/takeaway', '/dashboard/inventory', '/dashboard/settings/events', '/dashboard/settings/payroll/salary-structures', '/dashboard/reports/tips', '/dashboard/reports/events', '/dashboard/settings/sections', '/dashboard/settings/takeaway-delivery', '/dashboard/settings/tips', '/dashboard/expenses', '/dashboard/income']) {
  assert.ok(!none.includes(h), `${h} hidden without its plan module`)
}
// ...and every gated entry appears once its module(s) are granted.
const gated = NAV_ITEMS.filter((i) => i.module)
// (a restaurant and a non-restaurant venue between them: some entries, like Counter Order, are industry-specific)
const everything = [...hrefs(ctx('owner', 'restaurant', NAV_MODULE_KEYS)), ...hrefs(ctx('owner', 'gaming_cafe', NAV_MODULE_KEYS))]
assert.ok(gated.every((i) => everything.includes(i.href)), 'all gated entries visible with every module')
// Reports are open to every plan; only the events report also needs the events module.
assert.ok(none.includes('/dashboard/reports'), 'Reports is shown on every plan')
assert.ok(sectionTabsFor('/dashboard/reports', ctx('owner', 'restaurant', ['reports.events']))?.tabs.some((t) => t.label === 'Events'))
const cashier = hrefs(ctx('cashier'))
assert.ok(!cashier.includes('/dashboard/reports') && !cashier.includes('/dashboard/settings/team') && cashier.includes('/dashboard/customers') && cashier.includes('/dashboard/attendance'))

// Industry gating.
assert.ok(!hrefs(ctx('owner', 'restaurant')).includes('/dashboard/sessions'))
assert.ok(hrefs(ctx('owner', 'restaurant')).includes('/dashboard/floor'))
assert.ok(!hrefs(ctx('owner', 'gaming_cafe')).includes('/dashboard/floor'))

// Booking Management: one dropdown group for cafes, restaurants and studios; other industries keep the pages as a plain list.
const bookingGroup = (c: NavContext) => visibleNavGroups(c).find((g) => g.id === 'booking')
assert.deepEqual(bookingGroup(ctx('owner'))?.items.map((i) => i.label), ['Bookings', 'Sessions', 'Resources', 'Check-in Scan'])
assert.deepEqual(bookingGroup(ctx('owner', 'restaurant'))?.items.map((i) => i.label), ['Bookings', 'Resources', 'Check-in Scan'])
for (const ind of ['gaming_cafe', 'restaurant', 'recording_studio', 'podcast_studio', 'dance_studio']) assert.ok(bookingGroup(ctx('owner', ind))?.dropdown, `${ind} gets the dropdown`)
assert.ok(!bookingGroup(ctx('owner', 'vr_centre'))?.dropdown && bookingGroup(ctx('owner', 'vr_centre'))?.items.length === 4)

// Kitchen Management: dropdown for restaurants only; Take Order is the Tables page and is restaurant-only.
const kitchenGroup = (c: NavContext) => visibleNavGroups(c).find((g) => g.id === 'kitchen')
assert.deepEqual(kitchenGroup(ctx('owner', 'restaurant'))?.items.map((i) => i.label), ['Menu', 'Kitchen', 'Incoming Orders', 'Take Order', 'Void/Comp Requests'])
assert.ok(kitchenGroup(ctx('owner', 'restaurant'))?.dropdown)
assert.ok(!kitchenGroup(ctx('owner'))?.dropdown && !kitchenGroup(ctx('owner'))?.items.some((i) => i.label === 'Take Order'))

// Configuration: one dropdown for every industry; Business Profile is owner-only, Events needs its plan module.
const configGroup = (c: NavContext) => visibleNavGroups(c).find((g) => g.id === 'configuration')
assert.deepEqual(configGroup(ctx('owner', 'gaming_cafe', ['module.events', 'module.memberships', 'module.messaging']))?.items.map((i) => i.label), ['Pricing & Offers', 'Working Hours', 'Business Profile', 'Memberships', 'Events', 'Payments', 'Messaging', 'Billing'])
assert.ok(configGroup(ctx('owner'))?.dropdown && configGroup(ctx('owner', 'restaurant'))?.dropdown)
assert.deepEqual(configGroup(ctx('manager', 'gaming_cafe', ['module.memberships', 'module.messaging']))?.items.map((i) => i.label), ['Pricing & Offers', 'Working Hours', 'Memberships', 'Payments', 'Messaging'])
// A plan without them hides the entries (the pages and actions refuse regardless).
assert.deepEqual(configGroup(ctxOnly('manager', []))?.items.map((i) => i.label), undefined, 'a plan with no modules shows no Configuration entries a manager could use')

// Sidebar section order: daily work first, then people, money and insight, setup last.
const order = visibleNavGroups(ctx('owner', 'restaurant', ['module.inventory', 'module.expenses', 'module.website'])).map((g) => g.id)
const wanted = ['dashboard', 'booking', 'team', 'kitchen', 'website', 'billing', 'configuration']
assert.deepEqual(order.filter((id) => wanted.includes(id)), wanted)
// Website sits under its own 'Website Management' heading (right after Kitchen Management), not inside it.
assert.equal(order[order.indexOf('website') - 1], 'kitchen')
assert.deepEqual(visibleNavGroups(ctx('owner', 'gaming_cafe', ['module.website'])).find((g) => g.id === 'website')?.items.map((i) => i.label), ['Website'])
assert.equal(visibleNavGroups(ctxOnly('owner', [])).find((g) => g.id === 'website'), undefined, 'no Website entry without the module')
assert.ok(!hrefs(ctxOnly('owner', [])).includes('/dashboard/roster') && hrefs(ctxOnly('owner', ['module.roster'])).includes('/dashboard/roster'), 'Roster follows module.roster')
// Every gateable sidebar entry disappears when the plan grants nothing; only the four always-on ones stay.
assert.deepEqual(hrefs(ctxOnly('owner', [])).sort(), ['/dashboard', '/dashboard/payslips', '/dashboard/settings/billing', '/dashboard/settings/business'])
// …and a single module brings back exactly its own entry.
assert.deepEqual(hrefs(ctxOnly('owner', ['module.menu'])).filter((h) => h.startsWith('/dashboard/menu')), ['/dashboard/menu'])
assert.deepEqual(breadcrumbsFor('/dashboard/settings/website').map((c) => c.label), ['Dashboard', 'Website Management', 'Website'])

// Billing Management: a plain headed section (after Customer Management) listing Inventory, which needs its plan module.
const billingGroup = (c: NavContext) => visibleNavGroups(c).find((g) => g.id === 'billing')
assert.deepEqual(billingGroup(ctx('owner', 'gaming_cafe', ['module.inventory']))?.items.map((i) => i.label), ['Inventory'])
assert.ok(billingGroup(ctx('owner', 'gaming_cafe', ['module.inventory']))?.dropdown === undefined && !billingGroup(ctx('owner')))

// Counter Order: a Billing Management entry whose route redirects to Bookings; non-restaurant venues with the plan module only.
const counterItems = (c: NavContext) => billingGroup(c)?.items.filter((i) => i.label === 'Counter Order') ?? []
assert.deepEqual(billingGroup(ctx('owner', 'gaming_cafe', ['module.counter_orders']))?.items.map((i) => i.label), ['Counter Order'])
assert.equal(counterItems(ctx('owner', 'gaming_cafe', ['module.counter_orders']))[0]?.href, '/dashboard/counter-order')
assert.equal(counterItems(ctx('owner', 'gaming_cafe')).length, 0, 'needs the plan module')
assert.equal(counterItems(ctx('owner', 'restaurant', ['module.counter_orders'])).length, 0, 'restaurants take orders at the table')
assert.equal(counterItems(ctx('kitchen_staff', 'gaming_cafe', ['module.counter_orders'])).length, 0, 'walk-in roles only')

// Longest match: exactly one active entry, parent routes don't steal children.
const all = NAV_ITEMS
assert.equal(resolveActiveItem('/dashboard/reports', all)?.href, '/dashboard/reports')
assert.equal(resolveActiveItem('/dashboard/bookings/scan', all)?.href, '/dashboard/bookings/scan')
assert.equal(resolveActiveItem('/dashboard/bookings', all)?.href, '/dashboard/bookings')
assert.equal(resolveActiveItem('/dashboard/customers/abc', all)?.href, '/dashboard/customers')
assert.equal(resolveActiveItem('/dashboard/menu/items', all)?.href, '/dashboard/menu')
assert.equal(resolveActiveItem('/dashboard/settings/resources/units', all)?.href, '/dashboard/settings/resources')
assert.equal(resolveActiveItem('/dashboard/settings/promo-codes', all)?.label, 'Pricing & Offers')
assert.equal(resolveActiveItem('/dashboard/settings/payroll/runs', all)?.label, 'Payroll')
assert.equal(resolveActiveItem('/dashboard/settings/events/xyz/bracket', all)?.href, '/dashboard/settings/events')

// Section tabs: shown for tabbed pages, role/industry filtered, absent elsewhere.
assert.equal(sectionTabsFor('/dashboard/menu/items', ctx('owner', 'restaurant'))?.tabs.length, 3)
assert.equal(sectionTabsFor('/dashboard/menu/items', ctx('owner'))?.tabs.length, 2)
assert.equal(sectionTabsFor('/dashboard/settings/loyalty', ctx('manager'))?.tabs.length, 4)
// Reports: one sidebar entry, a tab strip for the pages (restaurant-only and plan-gated tabs filtered).
assert.equal(sectionTabsFor('/dashboard/reports/pnl', ctx('owner'))?.tabs.length, 5)
assert.equal(sectionTabsFor('/dashboard/reports', ctx('owner', 'restaurant', ['module.tips', 'reports.events']))?.tabs.length, 8)
assert.ok(!sectionTabsFor('/dashboard/reports', ctx('owner', 'restaurant'))?.tabs.some((t) => t.label === 'Tips' || t.label === 'Events'))
assert.equal(resolveActiveItem('/dashboard/reports/pnl', all)?.label, 'Reports')

// Breadcrumbs.
assert.deepEqual(breadcrumbsFor('/dashboard'), [{ label: 'Dashboard' }])
assert.deepEqual(breadcrumbsFor('/dashboard/reports/pnl').map((c) => c.label), ['Dashboard', 'Reports', 'Profit & loss'])
assert.deepEqual(breadcrumbsFor('/dashboard/menu/items').map((c) => c.label), ['Dashboard', 'Kitchen Management', 'Menu', 'Items'])
assert.deepEqual(
  breadcrumbsFor('/dashboard/customers/0b6e5f2a-1111-4222-8333-444455556666').map((c) => c.label),
  ['Dashboard', 'Customers', 'Details'],
)
assert.equal(breadcrumbsFor('/dashboard/reports/pnl').at(-1)?.href, undefined)

// ── Reports: one plan feature per report, the sidebar entry follows them ────
{
  const labelsOf = (c: NavContext) => visibleNavGroups(c).flatMap((g) => g.items).map((i) => i.label)
  const reportsHref = (c: NavContext) => visibleNavGroups(c).flatMap((g) => g.items).find((i) => i.label === 'Reports')?.href
  const tabsOf = (path: string, c: NavContext) => sectionTabsFor(path, c)?.tabs.map((t) => t.label) ?? []

  // No report feature: no sidebar entry at all.
  assert.ok(!labelsOf(ctxOnly('owner', [])).includes('Reports'), 'no report → no Reports entry')
  // One report: the entry links straight to it, wherever it sits in the order.
  assert.equal(reportsHref(ctxOnly('owner', ['reports.profit_loss'])), '/dashboard/reports/pnl')
  assert.equal(reportsHref(ctxOnly('owner', ['reports.payroll_cost'])), '/dashboard/reports/payroll')
  // Several: the first entitled one, and the tab strip lists only the entitled ones.
  const some = ctxOnly('owner', ['reports.employees', 'reports.revenue_bookings', 'reports.events'])
  assert.equal(reportsHref(some), '/dashboard/reports')
  assert.deepEqual(tabsOf('/dashboard/reports', some), ['Revenue & bookings', 'Employees', 'Events'])
  // Each key unlocks only its own tab.
  for (const r of REPORT_PAGES.filter((r) => r.key !== 'reports.restaurant')) {
    const only = ctxOnly('owner', [r.key])
    assert.equal(reportsHref(only), r.href, `${r.key} alone reaches ${r.href}`)
    for (const other of REPORT_PAGES) if (other.key !== r.key) assert.ok(!hrefs(only).includes(other.href) || other.href === r.href)
  }
  // The restaurant report is restaurant-only even when entitled.
  assert.ok(!labelsOf(ctxOnly('owner', ['reports.restaurant'], 'gaming_cafe')).includes('Reports'))
  assert.equal(reportsHref(ctxOnly('owner', ['reports.restaurant'], 'restaurant')), '/dashboard/reports/restaurant')
  // The Tips report keeps its own gate (Tip payouts).
  assert.equal(reportsHref(ctxOnly('owner', ['module.tips'], 'restaurant')), '/dashboard/reports/tips')
  // A cashier never sees Reports, whatever the plan grants.
  assert.ok(!labelsOf(ctxOnly('cashier' as NavContext['role'], REPORT_KEYS as string[])).includes('Reports'))
  // Highlighting: any report page lights the single Reports entry.
  const items = visibleNavGroups(ctxOnly('owner', ['reports.profit_loss'])).flatMap((g) => g.items)
  assert.equal(resolveActiveItem('/dashboard/reports/pnl', items)?.label, 'Reports')
  // Expenses and Other income are gated separately.
  assert.ok(labelsOf(ctxOnly('owner', ['module.expenses'])).includes('Expenses') && !labelsOf(ctxOnly('owner', ['module.expenses'])).includes('Other Income'))
  assert.ok(labelsOf(ctxOnly('owner', ['module.other_income'])).includes('Other Income') && !labelsOf(ctxOnly('owner', ['module.other_income'])).includes('Expenses'))
  console.log('tenant-nav: reports + ledgers gated independently')
}

// ── Pricing & Offers: four independent features, one sidebar entry ──────────
{
  const entry = (c: NavContext) => visibleNavGroups(c).flatMap((g) => g.items).find((i) => i.label === 'Pricing & Offers')
  const tabsOf = (c: NavContext) => sectionTabsFor('/dashboard/settings/tax-rates', c)?.tabs.map((t) => t.label) ?? []
  const PRICING = { 'pricing.tax_rates': '/dashboard/settings/tax-rates', 'pricing.happy_hours': '/dashboard/settings/happy-hours', 'pricing.promo_codes': '/dashboard/settings/promo-codes', 'customers.loyalty': '/dashboard/settings/loyalty' }
  assert.equal(entry(ctxOnly('owner', [])), undefined, 'no pricing feature → no entry')
  // Each feature alone shows the entry, linked to its own page, and unlocks only that page.
  for (const [key, href] of Object.entries(PRICING)) {
    const only = ctxOnly('owner', [key])
    assert.equal(entry(only)?.href, href, `${key} alone → ${href}`)
    for (const other of Object.values(PRICING)) if (other !== href) assert.ok(!hrefs(only).includes(other))
    assert.equal(resolveActiveItem(href, visibleNavGroups(only).flatMap((g) => g.items))?.label, 'Pricing & Offers')
  }
  // Any combination: the strip lists exactly the ones included, in order.
  assert.deepEqual(tabsOf(ctxOnly('owner', ['customers.loyalty', 'pricing.tax_rates'])), ['Tax rates', 'Loyalty'])
  assert.deepEqual(tabsOf(ctxOnly('manager', Object.keys(PRICING))), ['Tax rates', 'Happy hours', 'Promo codes', 'Loyalty'])
  assert.equal(entry(ctxOnly('owner', ['pricing.happy_hours', 'pricing.promo_codes']))?.href, '/dashboard/settings/happy-hours')
  // The weekday/weekend feature is not a sidebar page and does not light the entry.
  assert.equal(entry(ctxOnly('owner', ['pricing.weekday_weekend'])), undefined)
  console.log('tenant-nav: pricing features gated independently')
}

// ── Customer Management: every combination of the three features ──────────
{
  const customersHref = '/dashboard/customers'
  const loyaltyHref = '/dashboard/settings/loyalty'
  const all = ['customers.basic_list', 'customers.crm', 'customers.loyalty']
  for (let mask = 0; mask < 8; mask++) {
    const chosen = all.filter((_, i) => mask & (1 << i))
    for (const role of ['owner', 'manager'] as NavContext['role'][]) {
      const h = hrefs(ctxOnly(role, chosen))
      const name = `${role}: ${chosen.join('+') || 'none'}`
      // The directory entry follows the list feature alone — CRM or Loyalty never add it.
      assert.equal(h.includes(customersHref), chosen.includes('customers.basic_list'), `${name}: customers entry`)
      // The loyalty settings page follows the loyalty feature alone.
      assert.equal(h.includes(loyaltyHref), chosen.includes('customers.loyalty'), `${name}: loyalty entry`)
    }
  }
  // Customers is for staff roles only, whatever the plan grants.
  assert.ok(!hrefs(ctxOnly('kitchen' as NavContext['role'], all)).includes(customersHref))
  console.log('tenant-nav: customer management gated independently')
}

console.log('tenant-nav: all assertions passed')
