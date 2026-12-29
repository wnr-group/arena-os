/**
 * The industry registry (lib/industries/config.ts) — coverage and parity.
 *
 *   npx tsx scripts/test-industries.ts
 *
 * Pure: no database. The registry must stay in lock-step with the `tenant_industry`
 * enum (db/schema.ts mirrors the SQL enum), and the nav allowlists derived from it
 * must equal the hand-written lists they replaced.
 */
import assert from 'node:assert/strict'
import { tenantIndustry } from '../db/schema'
import {
  INDUSTRY_CONFIG,
  INDUSTRY_OPTIONS,
  INDUSTRY_VALUES,
  industriesWhere,
  industryConfig,
  industryLabel,
  isIndustry,
} from '../lib/industries/config'
import { STUDIO_SETUP_INDUSTRIES } from '../lib/booking/studio-setups'
import { NAV_ITEMS, NAV_GROUPS, visibleNavGroups } from '../lib/nav/tenant-nav'
import { INDUSTRY_SAMPLE } from '../lib/demo/sample-data'

let pass = 0
const check = (label: string, fn: () => void) => {
  fn()
  pass++
  console.log(`✓  ${label}`)
}

check('registry covers exactly the schema enum (no drift in either direction)', () => {
  assert.deepEqual([...INDUSTRY_VALUES].sort(), [...tenantIndustry.enumValues].sort())
})

check('the seven supported industries are all present — and no extras (no salon/turf)', () => {
  assert.deepEqual(
    [...INDUSTRY_VALUES].sort(),
    ['dance_studio', 'gaming_cafe', 'other', 'podcast_studio', 'recording_studio', 'restaurant', 'vr_centre'],
  )
})

check('every industry is fully described', () => {
  for (const v of INDUSTRY_VALUES) {
    const c = INDUSTRY_CONFIG[v]
    assert.ok(c.label && c.pickerLabel && c.description, `${v}: text`)
    assert.ok(c.icon, `${v}: icon`)
    assert.ok(c.terms.resource && c.terms.resources && c.terms.booking && c.terms.bookings, `${v}: terms`)
    assert.ok(c.highlights.length >= 3, `${v}: highlights`)
  }
})

check('every industry has a sample-data pack (the demo workspace is never empty)', () => {
  for (const v of INDUSTRY_VALUES) {
    const p = INDUSTRY_SAMPLE[v]
    assert.ok(p, `${v}: pack`)
    assert.ok(p.resourceTypes.length > 0 && p.customers.length > 0, `${v}: contents`)
    const typeNames = new Set(p.resourceTypes.map((t) => t.name))
    for (const r of p.resources) assert.ok(typeNames.has(r.type), `${v}: ${r.name} references a real type`)
  }
})

check('derived nav allowlists equal the lists they replaced', () => {
  assert.deepEqual(industriesWhere((c) => c.nav.kitchen), ['restaurant'])
  assert.deepEqual(
    industriesWhere((c) => c.nav.walkinSessions).sort(),
    ['dance_studio', 'gaming_cafe', 'other', 'podcast_studio', 'recording_studio', 'vr_centre'],
  )
  assert.deepEqual(
    industriesWhere((c) => c.nav.bookingDropdown).sort(),
    ['dance_studio', 'gaming_cafe', 'podcast_studio', 'recording_studio', 'restaurant'],
  )
  assert.deepEqual([...STUDIO_SETUP_INDUSTRIES].sort(), ['dance_studio', 'podcast_studio', 'recording_studio', 'vr_centre'])
})

check('every industry named by the nav exists in the registry', () => {
  const known = new Set<string>(INDUSTRY_VALUES)
  for (const i of NAV_ITEMS) for (const x of i.industries ?? []) assert.ok(known.has(x), `${i.href}: ${x}`)
  for (const g of NAV_GROUPS) for (const x of g.dropdown?.industries ?? []) assert.ok(known.has(x), `${g.id}: ${x}`)
})

check('every industry gets a usable sidebar, and only restaurants get the kitchen group', () => {
  const allModules = [...new Set(NAV_ITEMS.flatMap((i) => [i.module ?? []].flat()))]
  for (const v of INDUSTRY_VALUES) {
    const groups = visibleNavGroups({ role: 'owner', industry: v, enabledModules: allModules })
    assert.ok(groups.length > 0, `${v}: has nav`)
    const kitchen = groups.find((g) => g.id === 'kitchen')
    assert.equal(!!kitchen?.dropdown, v === 'restaurant', `${v}: kitchen dropdown`)
    const hrefs = groups.flatMap((g) => g.items.map((i) => i.href))
    assert.equal(hrefs.includes('/dashboard/sessions'), v !== 'restaurant', `${v}: sessions`)
    assert.equal(hrefs.includes('/dashboard/floor'), v === 'restaurant', `${v}: take order`)
  }
})

check('lookup helpers: labels, unknown values, picker options', () => {
  assert.equal(industryLabel('restaurant'), 'Restaurant')
  assert.equal(industryLabel('vr_centre'), 'VR Centre')
  assert.equal(industryLabel('nonsense'), 'Business')
  assert.equal(industryLabel(null), 'Business')
  assert.equal(industryConfig('nope'), INDUSTRY_CONFIG.other)
  assert.equal(isIndustry('gaming_cafe'), true)
  assert.equal(isIndustry('toString'), false)
  assert.equal(INDUSTRY_OPTIONS.length, INDUSTRY_VALUES.length)
  assert.deepEqual(INDUSTRY_OPTIONS.find(([v]) => v === 'other'), ['other', 'Other'])
})

console.log(`\nindustries: ${pass} checks passed`)
