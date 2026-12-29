/**
 * Onboarding resolution + the demo clock — the pure rules.
 *
 *   npx tsx scripts/test-onboarding-rules.ts
 *
 * No database. Covers lib/onboarding/state.ts (which step a signed-in person belongs on) and lib/demo/clock.ts
 * (when a workspace is in its demo, locked, or neither).
 */
import assert from 'node:assert/strict'
import {
  ONBOARDING_PATHS,
  orderWorkspaces,
  pathForDestination,
  resolveOnboarding,
  type OnboardingFacts,
} from '../lib/onboarding/state'
import {
  DEMO_DURATION_SECONDS,
  formatRemaining,
  resolveDemoState,
  subscriptionCoversWorkspace,
  type SubscriptionFacts,
} from '../lib/demo/clock'

let pass = 0
const check = (label: string, fn: () => void) => {
  fn()
  pass++
  console.log(`✓  ${label}`)
}

const ws = (slug: string, role = 'owner') => ({ tenantId: `t-${slug}`, slug, role })
const facts = (over: Partial<OnboardingFacts> = {}): OnboardingFacts => ({
  isPlatformAdmin: false,
  workspaces: [],
  progress: null,
  ...over,
})

// ── onboarding resolution ────────────────────────────────────────────────────
console.log('── which step does a signed-in person belong on? ──')

check('Scenario A: account only, nothing saved → business details', () => {
  assert.deepEqual(resolveOnboarding(facts()), { step: 'business' })
})
check('Scenario A: a progress row exists but the business step is unfinished → still business details', () => {
  assert.deepEqual(resolveOnboarding(facts({ progress: { businessComplete: false, tenant: null } })), { step: 'business' })
})
check('Scenario C: business details saved, no workspace → review & create (never asked again for details)', () => {
  assert.deepEqual(resolveOnboarding(facts({ progress: { businessComplete: true, tenant: null } })), { step: 'workspace' })
})
check('Scenario B: workspace exists → straight to its dashboard', () => {
  assert.deepEqual(resolveOnboarding(facts({ workspaces: [ws('neon')] })), { step: 'dashboard', tenantId: 't-neon', slug: 'neon' })
})
check('Scenario B beats stale progress: a workspace wins even if the progress row says the business step is open', () => {
  const d = resolveOnboarding(facts({ workspaces: [ws('neon')], progress: { businessComplete: false, tenant: null } }))
  assert.equal(d.step, 'dashboard')
})
check('an invited staff member (no business of their own) is sent to the workspace, not asked to create one', () => {
  assert.equal(resolveOnboarding(facts({ workspaces: [ws('acme', 'cashier')] })).step, 'dashboard')
})
check('workspace already created by onboarding but access since lost → still the dashboard, never offered a second create', () => {
  const d = resolveOnboarding(facts({ progress: { businessComplete: true, tenant: { id: 't1', slug: 'old' } } }))
  assert.deepEqual(d, { step: 'dashboard', tenantId: 't1', slug: 'old' })
})
check('a platform admin goes to the admin panel, not onboarding', () => {
  assert.deepEqual(resolveOnboarding(facts({ isPlatformAdmin: true })), { step: 'admin' })
  assert.deepEqual(resolveOnboarding(facts({ isPlatformAdmin: true, workspaces: [ws('x')] })), { step: 'admin' })
})
check('exhaustive: once ANY workspace exists, no combination ever resolves to an onboarding step', () => {
  for (const businessComplete of [false, true]) {
    for (const progress of [null, { businessComplete, tenant: null }, { businessComplete, tenant: { id: 't', slug: 's' } }]) {
      const step = resolveOnboarding(facts({ workspaces: [ws('a')], progress })).step
      assert.equal(step, 'dashboard')
    }
  }
})
check('paths: each destination maps to its page; a dashboard goes through /continue (which mints the handoff)', () => {
  assert.equal(pathForDestination({ step: 'business' }), '/onboarding/business')
  assert.equal(pathForDestination({ step: 'workspace' }), '/onboarding/workspace')
  assert.equal(pathForDestination({ step: 'dashboard', tenantId: 't', slug: 's' }), ONBOARDING_PATHS.continue)
  assert.equal(pathForDestination({ step: 'admin' }), '/admin')
})
check('several workspaces: owned first, then oldest — stable and predictable', () => {
  const d = (n: number) => new Date(2026, 0, n)
  const ordered = orderWorkspaces([
    { role: 'manager', createdAt: d(1), slug: 'old-manager' },
    { role: 'owner', createdAt: d(5), slug: 'newer-owner' },
    { role: 'owner', createdAt: d(2), slug: 'older-owner' },
  ])
  assert.deepEqual(ordered.map((w) => w.slug), ['older-owner', 'newer-owner', 'old-manager'])
})

// ── the demo clock ───────────────────────────────────────────────────────────
console.log('\n── demo state ──')

const NOW = new Date('2026-06-01T12:00:00Z')
const at = (ms: number) => new Date(NOW.getTime() + ms)
const sub = (over: Partial<SubscriptionFacts> = {}): SubscriptionFacts => ({
  status: 'active',
  gatewaySubscriptionId: 'sub_123',
  currentPeriodEnd: at(30 * 86400_000),
  pastDueSince: null,
  ...over,
})
const demo = (expiresInMs: number, convertedAt: Date | null = null) => ({ expiresAt: at(expiresInMs), convertedAt })
const kind = (a: Parameters<typeof resolveDemoState>[0]) => resolveDemoState(a).kind

check('the demo is ten minutes', () => assert.equal(DEMO_DURATION_SECONDS, 600))
check('no demo row → not a demo workspace', () => {
  assert.equal(kind({ demo: null, dbNow: NOW, subscription: null }), 'none')
})
check('inside the window → active, with the time left measured against the DB clock', () => {
  const s = resolveDemoState({ demo: demo(600_000), dbNow: NOW, subscription: null })
  assert.equal(s.kind, 'active')
  if (s.kind === 'active') {
    assert.equal(s.remainingMs, 600_000)
    assert.equal(s.expiresAt.getTime(), at(600_000).getTime())
  }
})
check('boundary: at exactly the expiry instant the workspace is locked (the deadline is reached at >=, not >)', () => {
  assert.equal(kind({ demo: demo(0), dbNow: NOW, subscription: null }), 'locked')
  assert.equal(kind({ demo: demo(1), dbNow: NOW, subscription: null }), 'active')
})
check('expired and unpaid → locked', () => {
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: null }), 'locked')
})
check('the verdict depends only on the stored expiry and the DB clock — never on anything the client sends', () => {
  // The function has no client input to vary; the same facts always give the same answer.
  const a = resolveDemoState({ demo: demo(-5000), dbNow: NOW, subscription: null })
  const b = resolveDemoState({ demo: demo(-5000), dbNow: NOW, subscription: null })
  assert.deepEqual(a, b)
})
check('a refresh / re-login / second browser re-reads the same expiry, so the remaining time only ever shrinks', () => {
  const first = resolveDemoState({ demo: demo(300_000), dbNow: NOW, subscription: null })
  const later = resolveDemoState({ demo: demo(300_000), dbNow: at(120_000), subscription: null })
  assert.ok(first.kind === 'active' && later.kind === 'active' && later.remainingMs === first.remainingMs - 120_000)
})
check('expired, then a payment-confirmed (active) plan → unlocked', () => {
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: sub() }), 'none')
})
check('expired, checkout started but NOT paid (trialing with a gateway id) → still locked', () => {
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: sub({ status: 'trialing' }) }), 'locked')
})
check('expired, operator-assigned plan or signup trial (trialing, no gateway) → unlocked', () => {
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: sub({ status: 'trialing', gatewaySubscriptionId: null }) }), 'none')
})
check('expired, subscription past_due inside its dunning grace → unlocked; long past grace → locked', () => {
  const inGrace = sub({ status: 'past_due', currentPeriodEnd: at(-2 * 86400_000), pastDueSince: at(-86400_000) })
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: inGrace }), 'none')
  const pastGrace = sub({ status: 'past_due', currentPeriodEnd: at(-400 * 86400_000), pastDueSince: at(-365 * 86400_000) })
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: pastGrace }), 'locked')
})
check('an "active" row whose paid period has already ended does not unlock (status AND clock, as entitlements do)', () => {
  assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: sub({ currentPeriodEnd: at(-1000) }) }), 'locked')
})
check('a cancelled / expired subscription never unlocks', () => {
  for (const status of ['cancelled', 'expired']) {
    assert.equal(subscriptionCoversWorkspace(sub({ status }), NOW), false)
    assert.equal(kind({ demo: demo(-1000), dbNow: NOW, subscription: sub({ status }) }), 'locked')
  }
})
check('previously paid (converted) but the plan later lapsed → ordinary no-plan behaviour, NOT the demo wall', () => {
  assert.equal(kind({ demo: demo(-1000, at(-86400_000)), dbNow: NOW, subscription: null }), 'none')
})
check('paid during the demo → no countdown at all', () => {
  assert.equal(kind({ demo: demo(300_000), dbNow: NOW, subscription: sub() }), 'none')
})
check('demo expiry and subscription status are independent: an unpaid active demo is unaffected by an unrelated cancelled row', () => {
  assert.equal(kind({ demo: demo(300_000), dbNow: NOW, subscription: sub({ status: 'cancelled' }) }), 'active')
})
check('formatRemaining: m:ss, rounded up, clamped at zero', () => {
  assert.equal(formatRemaining(600_000), '10:00')
  assert.equal(formatRemaining(599_001), '10:00')
  assert.equal(formatRemaining(61_000), '1:01')
  assert.equal(formatRemaining(59_000), '0:59')
  assert.equal(formatRemaining(1), '0:01')
  assert.equal(formatRemaining(0), '0:00')
  assert.equal(formatRemaining(-5000), '0:00')
})

console.log(`\nonboarding rules: ${pass} checks passed`)
