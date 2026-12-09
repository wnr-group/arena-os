import assert from 'node:assert/strict'
import {
  NAV_ITEMS,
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
const owner = hrefs(ctx('owner', 'gaming_cafe', ['module.expenses']))
assert.ok(owner.includes('/settings/billing') && owner.includes('/settings/payroll/salary-structures') && owner.includes('/expenses'))
const manager = hrefs(ctx('manager'))
assert.ok(!manager.includes('/settings/billing') && !manager.includes('/settings/business') && manager.includes('/reports/pnl'))
assert.ok(!manager.includes('/expenses'), 'plan module hides Expenses')
const cashier = hrefs(ctx('cashier'))
assert.ok(!cashier.includes('/reports') && !cashier.includes('/settings/team') && cashier.includes('/customers') && cashier.includes('/attendance'))

// Industry gating.
assert.ok(!hrefs(ctx('owner', 'restaurant')).includes('/sessions'))
assert.ok(hrefs(ctx('owner', 'restaurant')).includes('/floor'))
assert.ok(!hrefs(ctx('owner', 'gaming_cafe')).includes('/floor'))

// Longest match: exactly one active entry, parent routes don't steal children.
const all = NAV_ITEMS
assert.equal(resolveActiveItem('/reports', all)?.href, '/reports')
assert.equal(resolveActiveItem('/reports/pnl', all)?.href, '/reports/pnl')
assert.equal(resolveActiveItem('/reports/employees', all)?.href, '/reports/employees')
assert.equal(resolveActiveItem('/bookings/scan', all)?.href, '/bookings/scan')
assert.equal(resolveActiveItem('/bookings', all)?.href, '/bookings')
assert.equal(resolveActiveItem('/customers/abc', all)?.href, '/customers')
assert.equal(resolveActiveItem('/menu/items', all)?.href, '/menu')
assert.equal(resolveActiveItem('/settings/resources/units', all)?.href, '/settings/resources')
assert.equal(resolveActiveItem('/settings/promo-codes', all)?.label, 'Pricing & Offers')
assert.equal(resolveActiveItem('/settings/payroll/runs', all)?.label, 'Payroll')
assert.equal(resolveActiveItem('/settings/events/xyz/bracket', all)?.href, '/settings/events')

// Section tabs: shown for tabbed pages, role/industry filtered, absent elsewhere.
assert.equal(sectionTabsFor('/menu/items', ctx('owner', 'restaurant'))?.tabs.length, 3)
assert.equal(sectionTabsFor('/menu/items', ctx('owner'))?.tabs.length, 2)
assert.equal(sectionTabsFor('/settings/loyalty', ctx('manager'))?.tabs.length, 4)
assert.equal(sectionTabsFor('/reports', ctx('owner')), null)

// Breadcrumbs.
assert.deepEqual(breadcrumbsFor('/dashboard'), [{ label: 'Overview' }])
assert.deepEqual(breadcrumbsFor('/reports/pnl').map((c) => c.label), ['Overview', 'Reports & Insights', 'Profit & Loss'])
assert.deepEqual(breadcrumbsFor('/menu/items').map((c) => c.label), ['Overview', 'Catalog', 'Menu', 'Items'])
assert.deepEqual(
  breadcrumbsFor('/customers/0b6e5f2a-1111-4222-8333-444455556666').map((c) => c.label),
  ['Overview', 'Customers & Offers', 'Customers', 'Details'],
)
assert.equal(breadcrumbsFor('/reports/pnl').at(-1)?.href, undefined)

console.log('tenant-nav: all assertions passed')
