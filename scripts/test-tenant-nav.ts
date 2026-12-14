import assert from 'node:assert/strict'
import {
  NAV_ITEMS,
  NAV_MODULE_KEYS,
  breadcrumbsFor,
  resolveActiveItem,
  sectionTabsFor,
  visibleNavGroups,
  type NavContext,
} from '../lib/nav/tenant-nav'

const ctx = (role: NavContext['role'], industry = 'gaming_cafe', enabledModules: string[] = []): NavContext => ({ role, industry, enabledModules })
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

// Plan gating: a workspace with no modules sees none of the plan-gated entries.
const none = hrefs(ctx('owner', 'restaurant'))
for (const h of ['/dashboard/reservations', '/dashboard/waitlist', '/dashboard/orders/takeaway', '/dashboard/inventory', '/dashboard/settings/events', '/dashboard/settings/payroll/salary-structures', '/dashboard/reports/tips', '/dashboard/reports/events', '/dashboard/settings/sections', '/dashboard/settings/takeaway-delivery', '/dashboard/settings/tips', '/dashboard/expenses', '/dashboard/income']) {
  assert.ok(!none.includes(h), `${h} hidden without its plan module`)
}
// ...and every gated entry appears once its module(s) are granted.
const gated = NAV_ITEMS.filter((i) => i.module)
const everything = hrefs(ctx('owner', 'restaurant', NAV_MODULE_KEYS))
assert.ok(gated.every((i) => everything.includes(i.href)), 'all gated entries visible with every module')
// Reports are open to every plan; only the events report also needs the events module.
assert.ok(none.includes('/dashboard/reports'), 'Reports is shown on every plan')
assert.ok(sectionTabsFor('/dashboard/reports', ctx('owner', 'restaurant', ['module.events']))?.tabs.some((t) => t.label === 'Events'))
const cashier = hrefs(ctx('cashier'))
assert.ok(!cashier.includes('/dashboard/reports') && !cashier.includes('/dashboard/settings/team') && cashier.includes('/dashboard/customers') && cashier.includes('/dashboard/attendance'))

// Industry gating.
assert.ok(!hrefs(ctx('owner', 'restaurant')).includes('/dashboard/sessions'))
assert.ok(hrefs(ctx('owner', 'restaurant')).includes('/dashboard/floor'))
assert.ok(!hrefs(ctx('owner', 'gaming_cafe')).includes('/dashboard/floor'))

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
assert.equal(sectionTabsFor('/dashboard/reports', ctx('owner', 'restaurant', ['module.tips', 'module.events']))?.tabs.length, 8)
assert.ok(!sectionTabsFor('/dashboard/reports', ctx('owner', 'restaurant'))?.tabs.some((t) => t.label === 'Tips' || t.label === 'Events'))
assert.equal(resolveActiveItem('/dashboard/reports/pnl', all)?.label, 'Reports')

// Breadcrumbs.
assert.deepEqual(breadcrumbsFor('/dashboard'), [{ label: 'Overview' }])
assert.deepEqual(breadcrumbsFor('/dashboard/reports/pnl').map((c) => c.label), ['Overview', 'Reports & Insights', 'Reports', 'Profit & loss'])
assert.deepEqual(breadcrumbsFor('/dashboard/menu/items').map((c) => c.label), ['Overview', 'Catalog', 'Menu', 'Items'])
assert.deepEqual(
  breadcrumbsFor('/dashboard/customers/0b6e5f2a-1111-4222-8333-444455556666').map((c) => c.label),
  ['Overview', 'Customers & Offers', 'Customers', 'Details'],
)
assert.equal(breadcrumbsFor('/dashboard/reports/pnl').at(-1)?.href, undefined)

console.log('tenant-nav: all assertions passed')
