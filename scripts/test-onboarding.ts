/**
 * Persisted onboarding, the 10-minute server-authoritative demo, workspace locking, the cross-subdomain
 * handoff and purchase/restoration — end to end against a real database.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-onboarding.ts
 *
 * ── What is real and what is faked ──────────────────────────────────────────
 * REAL: the database and every migration (RLS, grants, the immutable-clock trigger), the server actions called the
 * way the browser calls them, the real session lookup (getCurrentUser), the real guards (requireContext/requireOwner),
 * readDemoState/readEntitlements, the handoff route handler, the /onboarding/continue route handler, the real login
 * action, the real platform-razorpay webhook with real HMAC signatures, and the shared provisioning transaction.
 *
 * FAKED: only the cookie jar / request headers (scripts/next-runtime-stub.cjs) and the HTTP call to Razorpay
 * (the injectable seam subscribeTenantToPlan already exposes). No guard, policy or business rule is stubbed.
 */
import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { Pool } from 'pg'
import { loadEnv } from './env'

loadEnv()

let pass = 0
let fail = 0
const section = (s: string) => console.log(`\n── ${s} ──`)
async function check(label: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    pass++
    console.log(`✓  ${label}`)
  } catch (e) {
    fail++
    console.log(`✗ FAIL  ${label}\n        ${(e as Error).message.split('\n')[0]}`)
  }
}

type Jar = { __ARENA_TEST_SESSION?: string; __ARENA_TEST_HEADERS?: Record<string, string> }
const g = globalThis as unknown as Jar

async function main() {
  const { NextRequest } = await import('next/server')
  const { eq, sql } = await import('drizzle-orm')
  const { ownerDb, withUser } = await import('../db')
  const schema = await import('../db/schema')
  const { sessions, users, tenants, memberships, branches, workspaceDemos, onboardingProgress, authHandoffs } = schema

  const { INDUSTRY_VALUES } = await import('../lib/industries/config')
  const { INDUSTRY_SAMPLE } = await import('../lib/demo/sample-data')
  const onboarding = await import('../lib/actions/onboarding')
  const signupActions = await import('../lib/actions/signup')
  const { login } = await import('../lib/actions/auth')
  const svc = await import('../lib/onboarding/service')
  const { onboardingGate } = await import('../lib/onboarding/gate')
  const { mintHandoff, redeemHandoff, hashHandoffToken } = await import('../lib/auth/handoff')
  const handoffRoute = await import('../app/auth/handoff/route')
  const continueRoute = await import('../app/onboarding/continue/route')
  const { readDemoState } = await import('../lib/demo/state')
  const { getDemoClock } = await import('../lib/actions/demo')
  const { readEntitlements } = await import('../lib/platform/entitlements')
  const { requireContext, requireOwner, AuthError, DEMO_LOCKED_MESSAGE } = await import('../lib/auth/guard')
  const { getActiveContext } = await import('../lib/tenant/context')
  const { provisionTenant } = await import('../lib/platform/provision')
  const { selfServeSignup } = await import('../lib/signup/service')
  const { subscribeTenantToPlan } = await import('../lib/platform/billing/subscribe')
  const { encryptSecret } = await import('../lib/security/encryption')
  const { POST: webhookPOST } = await import('../app/api/webhooks/platform-razorpay/route')
  const { hashPassword } = await import('../lib/auth/password')

  const owner = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const sha = (t: string) => createHash('sha256').update(t).digest('hex')
  const tag = randomBytes(3).toString('hex')
  const slugFor = (s: string) => `onb${tag}-${s}`
  const emailFor = (s: string) => `${s}.${tag}@onboarding.test`

  const createdUsers: string[] = []
  const createdTenants: string[] = []
  const planIds: string[] = []

  /** A user with a real password hash and a live session token. */
  async function mkUser(name: string, opts: { admin?: boolean } = {}) {
    const [u] = await ownerDb
      .insert(users)
      .values({ email: emailFor(name), passwordHash: await hashPassword('onboard-pass-1'), fullName: `Test ${name}`, isPlatformAdmin: !!opts.admin })
      .returning({ id: users.id })
    createdUsers.push(u.id)
    const token = randomBytes(32).toString('hex')
    await ownerDb.insert(sessions).values({ id: sha(token), userId: u.id, expiresAt: new Date(Date.now() + 3600_000) })
    return { id: u.id, token, email: emailFor(name) }
  }
  const as = (who: { token: string } | null) => {
    g.__ARENA_TEST_SESSION = who?.token
  }
  const onHost = (slug: string | null) => {
    g.__ARENA_TEST_HEADERS = slug ? { 'x-tenant-slug': slug } : {}
  }
  const saved = (slug: string, over: Record<string, unknown> = {}) => ({
    businessName: 'Neon Arena',
    industry: 'gaming_cafe',
    contactPhone: '98765 43210',
    city: 'Bengaluru',
    address: '12 MG Road',
    slug,
    ...over,
  })
  const track = (tenantId: string) => createdTenants.push(tenantId)
  /** drizzle wraps driver errors as "Failed query…" with the Postgres error in `cause`; match either. */
  const deniedBy = (p: Promise<unknown>, what = /permission denied/) =>
    assert.rejects(p, (e: Error & { cause?: Error }) => what.test(e.message) || what.test(e.cause?.message ?? ''))
  /** Run something that ends in next/navigation's redirect() and return the target path. */
  async function redirectOf(fn: () => Promise<unknown>): Promise<string | null> {
    try {
      await fn()
      return null
    } catch (e) {
      const d = (e as { digest?: string }).digest
      if (typeof d === 'string' && d.startsWith('NEXT_REDIRECT')) return d.split(';')[2]
      throw e
    }
  }

  // ── platform fixtures: Razorpay credentials + a top-tier plan ──────────────
  const PLATFORM_SECRET = `whsec_${randomBytes(16).toString('hex')}`
  const PLATFORM_KEY_SECRET = `rzpsecret_${randomBytes(12).toString('hex')}`
  await owner.query(
    `insert into platform_payment_settings (id, razorpay_key_id, razorpay_key_secret_encrypted, razorpay_webhook_secret_encrypted)
     values (true, $1, $2, $3)
     on conflict (id) do update set razorpay_key_id = excluded.razorpay_key_id,
       razorpay_key_secret_encrypted = excluded.razorpay_key_secret_encrypted,
       razorpay_webhook_secret_encrypted = excluded.razorpay_webhook_secret_encrypted`,
    [`rzp_test_${tag}`, encryptSecret(PLATFORM_KEY_SECRET, 'platform:razorpay'), encryptSecret(PLATFORM_SECRET, 'platform:razorpay')],
  )
  const gwMonthly = `plan_onb_m_${tag}`
  // tier 99: higher than any seeded plan, so it IS "the top of the ladder" the demo grants.
  const top = await owner.query<{ id: string }>(
    `insert into plans (name, monthly_price, annual_price, currency, active, gateway, gateway_monthly_plan_id, tier, code)
     values ($1,'1500.00','15000.00','INR',true,'razorpay',$2,99,$3) returning id`,
    [`Onb Top ${tag}`, gwMonthly, `onbtop${tag}`],
  )
  const topPlanId = top.rows[0].id
  planIds.push(topPlanId)
  await owner.query(
    `insert into plan_entitlements (plan_id, key, value) values
       ($1,'module.payroll','true'::jsonb), ($1,'module.kitchen','true'::jsonb), ($1,'max_branches','7'::jsonb)`,
    [topPlanId],
  )
  const gateway = {
    fetchPlan: async (_c: unknown, planId: string) => ({ id: planId, item: { amount: 150000, currency: 'INR' }, period: 'monthly' }),
    createCustomer: async () => ({ id: `cust_${randomBytes(6).toString('hex')}` }),
    createSubscription: async () => {
      const id = `sub_${randomBytes(8).toString('hex')}`
      return { id, short_url: `https://rzp.io/i/${id}`, status: 'created' }
    },
    cancelSubscription: async () => ({ id: 'x', status: 'cancelled' }),
    credentials: async () => ({ keyId: `rzp_test_${tag}`, keySecret: PLATFORM_KEY_SECRET, webhookSecret: PLATFORM_SECRET }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any

  try {
    // ══ 1. the registry against the REAL enum ═══════════════════════════════
    section('industry registry vs the live database enum')
    await check('registry values == enum_range(tenant_industry) in the migrated database', async () => {
      const r = await owner.query<{ v: string }>(`select unnest(enum_range(null::public.tenant_industry))::text as v`)
      assert.deepEqual(r.rows.map((x) => x.v).sort(), [...INDUSTRY_VALUES].sort())
    })

    // ══ 2. step 1 — the account ═════════════════════════════════════════════
    section('step 1 — account (name, email, password, confirm)')
    onHost(null)
    as(null)
    const email1 = emailFor('newbie')
    await check('mismatched passwords are refused and nothing is created', async () => {
      const r = await onboarding.registerOnboardingAccount({ ownerName: 'New Person', ownerEmail: email1, ownerPassword: 'longenough1', ownerPasswordConfirm: 'different1' })
      assert.match(r.error ?? '', /do not match/)
      const n = await owner.query('select 1 from users where email=$1', [email1])
      assert.equal(n.rowCount, 0)
    })
    await check('a valid account is created WITHOUT a phone number and continues to the business step', async () => {
      const r = await onboarding.registerOnboardingAccount({ ownerName: 'New Person', ownerEmail: email1, ownerPassword: 'longenough1', ownerPasswordConfirm: 'longenough1' })
      assert.equal(r.ok, true)
      assert.equal(r.next, '/onboarding/business')
      const u = await owner.query<{ id: string; phone: string | null; full_name: string }>('select id, phone, full_name from users where email=$1', [email1])
      assert.equal(u.rowCount, 1)
      assert.equal(u.rows[0].phone, null)
      assert.equal(u.rows[0].full_name, 'New Person')
      createdUsers.push(u.rows[0].id)
      const w = await owner.query('select 1 from tenants t join memberships m on m.tenant_id=t.id where m.user_id=$1', [u.rows[0].id])
      assert.equal(w.rowCount, 0, 'no workspace yet')
    })
    await check('the same email again → a field error, not a second account', async () => {
      const r = await onboarding.registerOnboardingAccount({ ownerName: 'New Person', ownerEmail: email1, ownerPassword: 'longenough1', ownerPasswordConfirm: 'longenough1' })
      assert.equal(r.field, 'ownerEmail')
      const n = await owner.query('select 1 from users where email=$1', [email1])
      assert.equal(n.rowCount, 1)
    })
    await check('REGRESSION "Book a demo": registerAccount still demands a phone and still returns to /?demo=1', async () => {
      const bad = await signupActions.registerAccount({ ownerName: 'Demo Person', ownerEmail: emailFor('demoguy'), ownerPassword: 'longenough1', ownerPasswordConfirm: 'longenough1' })
      assert.ok(bad.error, 'a missing mobile number is still refused on the demo path')
      const ok = await signupActions.registerAccount({ ownerName: 'Demo Person', ownerEmail: emailFor('demoguy'), ownerPhone: '9876543210', ownerPassword: 'longenough1', ownerPasswordConfirm: 'longenough1' })
      assert.equal(ok.ok, true)
      assert.equal(ok.next, '/?demo=1')
      const u = await owner.query<{ id: string; phone: string }>('select id, phone from users where email=$1', [emailFor('demoguy')])
      assert.equal(u.rows[0].phone, '+919876543210')
      createdUsers.push(u.rows[0].id)
    })

    // ══ 3. Scenario A + step 2 — persisted business details ═════════════════
    section('Scenario A / step 2 — business details are persisted and resumable')
    const alice = await mkUser('alice')
    const aliceSlug = slugFor('alice')

    await check('a signed-in user with nothing saved resolves to the business step', async () => {
      assert.equal((await svc.resolveOnboardingFor({ id: alice.id, isPlatformAdmin: false })).step, 'business')
    })
    await check('saving details requires a session', async () => {
      as(null)
      const r = await onboarding.saveBusiness(saved(aliceSlug))
      assert.match(r.error ?? '', /sign in/i)
    })
    as(alice)
    await check('validation: name, type, phone and city are required, with plain messages', async () => {
      assert.match((await onboarding.saveBusiness(saved(aliceSlug, { businessName: '  ' }))).error ?? '', /business name/i)
      assert.match((await onboarding.saveBusiness(saved(aliceSlug, { industry: 'salon' }))).error ?? '', /business type/i)
      assert.match((await onboarding.saveBusiness(saved(aliceSlug, { contactPhone: '12345' }))).error ?? '', /10-digit/)
      assert.match((await onboarding.saveBusiness(saved(aliceSlug, { city: '' }))).error ?? '', /city/i)
      const r = await onboarding.saveBusiness(saved('Bad Slug!'))
      assert.equal(r.field, 'slug')
      assert.equal((await owner.query('select 1 from onboarding_progress where user_id=$1', [alice.id])).rowCount, 0, 'invalid input saved nothing')
    })
    await check('valid details are saved and the person is sent to the review step', async () => {
      const r = await onboarding.saveBusiness(saved(aliceSlug))
      assert.equal(r.ok, true)
      assert.equal(r.next, '/onboarding/workspace')
    })
    await check('every field is in the database (E.164 phone, normalised slug) and the step is stamped', async () => {
      const p = await owner.query('select * from onboarding_progress where user_id=$1', [alice.id])
      assert.equal(p.rowCount, 1)
      const row = p.rows[0]
      assert.equal(row.business_name, 'Neon Arena')
      assert.equal(row.industry, 'gaming_cafe')
      assert.equal(row.contact_phone, '+919876543210')
      assert.equal(row.city, 'Bengaluru')
      assert.equal(row.address, '12 MG Road')
      assert.equal(row.slug, aliceSlug)
      assert.ok(row.business_completed_at)
      assert.equal(row.tenant_id, null)
    })
    await check('Scenario C: logout/login/refresh/another browser — resolution comes from the database: review step', async () => {
      assert.equal((await svc.resolveOnboardingFor({ id: alice.id, isPlatformAdmin: false })).step, 'workspace')
      const draft = await svc.readBusinessDraft(alice.id)
      assert.equal(draft.businessName, 'Neon Arena')
      assert.equal(draft.complete, true)
      assert.equal(draft.workspaceCreated, false)
    })
    await check('editing the details overwrites the SAME row (never a second one) and keeps the step done', async () => {
      const r = await onboarding.saveBusiness(saved(aliceSlug, { businessName: 'Neon Arena Pro', city: 'Mysuru' }))
      assert.equal(r.ok, true)
      const p = await owner.query('select business_name, city from onboarding_progress where user_id=$1', [alice.id])
      assert.equal(p.rowCount, 1)
      assert.equal(p.rows[0].business_name, 'Neon Arena Pro')
      assert.equal(p.rows[0].city, 'Mysuru')
      assert.equal((await svc.resolveOnboardingFor({ id: alice.id, isPlatformAdmin: false })).step, 'workspace')
    })
    await check('an address already taken by a real workspace is refused as a slug error', async () => {
      const taken = await provisionTenant({ companyName: 'Taken Co', slug: slugFor('taken'), industry: 'other', currency: 'INR', timezone: 'Asia/Kolkata', ownerEmail: emailFor('takenowner'), ownerName: 'Taken Owner', ownerPassword: 'takenpass123' })
      track(taken.tenantId)
      createdUsers.push(taken.userId)
      const r = await onboarding.saveBusiness(saved(slugFor('taken')))
      assert.equal(r.field, 'slug')
    })
    await check('saving is refused for another person: the user id is never a parameter (a second user has their own row)', async () => {
      const bob = await mkUser('bob')
      as(bob)
      await onboarding.saveBusiness(saved(slugFor('bobs'), { businessName: 'Bob Bistro', industry: 'restaurant' }))
      const rows = await owner.query('select user_id, business_name from onboarding_progress where user_id in ($1,$2) order by business_name', [alice.id, bob.id])
      assert.equal(rows.rowCount, 2)
      assert.equal(rows.rows.find((r) => r.user_id === alice.id).business_name, 'Neon Arena Pro')
      as(alice)
    })

    // ══ 4. page gate ════════════════════════════════════════════════════════
    section('page gate: direct URL access lands on the right step')
    await check('signed out → login (with the page remembered)', async () => {
      as(null)
      assert.equal(await redirectOf(() => onboardingGate('/onboarding/business', ['business'])), '/login?next=%2Fonboarding%2Fbusiness')
      as(alice)
    })
    await check('details saved: the review step is allowed, and editing the business step is allowed too', async () => {
      assert.equal(await redirectOf(() => onboardingGate('/onboarding/workspace', ['workspace'])), null)
      assert.equal(await redirectOf(() => onboardingGate('/onboarding/business', ['business', 'workspace'])), null)
    })
    await check('nothing saved: the review step bounces to the business step (a step cannot be skipped)', async () => {
      const fresh = await mkUser('fresh')
      as(fresh)
      assert.equal(await redirectOf(() => onboardingGate('/onboarding/workspace', ['workspace'])), '/onboarding/business')
      as(alice)
    })
    await check('a workspace subdomain has no onboarding at all (404)', async () => {
      onHost('someslug')
      let threw = false
      try {
        await onboardingGate('/onboarding/business', ['business'])
      } catch (e) {
        threw = String((e as { digest?: string }).digest).includes('NEXT_HTTP_ERROR_FALLBACK;404') || String((e as Error).message).includes('NEXT_NOT_FOUND')
      }
      onHost(null)
      assert.equal(threw, true)
    })

    // ══ 5. step 3 — workspace creation ══════════════════════════════════════
    section('step 3 — create the workspace')
    let aliceTenantId = ''
    let firstExpiry = ''
    await check('creating requires a session', async () => {
      as(null)
      assert.match((await onboarding.createWorkspace()).error ?? '', /sign in/i)
      as(alice)
    })
    await check('creating returns a handoff URL on the WORKSPACE subdomain (not the root domain)', async () => {
      const r = await onboarding.createWorkspace()
      assert.equal(r.ok, true)
      const url = new URL(r.redirectUrl!)
      assert.ok(url.hostname.startsWith(`${aliceSlug}.`), url.hostname)
      assert.equal(url.pathname, '/auth/handoff')
      assert.match(url.searchParams.get('token') ?? '', /^[0-9a-f]{64}$/)
    })
    await check('tenant: right name/industry, status trial (nobody has paid), INR / Asia-Kolkata', async () => {
      const t = await owner.query('select * from tenants where slug=$1', [aliceSlug])
      assert.equal(t.rowCount, 1)
      aliceTenantId = t.rows[0].id
      track(aliceTenantId)
      assert.equal(t.rows[0].name, 'Neon Arena Pro')
      assert.equal(t.rows[0].industry, 'gaming_cafe')
      assert.equal(t.rows[0].status, 'trial')
      assert.equal(t.rows[0].currency, 'INR')
    })
    await check('Main Branch carries the saved location and contact; the owner membership is the OWNER role', async () => {
      const b = await owner.query('select name, city, address, phone, is_primary from branches where tenant_id=$1', [aliceTenantId])
      assert.equal(b.rowCount, 1)
      assert.deepEqual(b.rows[0], { name: 'Main Branch', city: 'Mysuru', address: '12 MG Road', phone: '+919876543210', is_primary: true })
      const m = await owner.query('select role, status, email from memberships where tenant_id=$1 and user_id=$2', [aliceTenantId, alice.id])
      assert.equal(m.rowCount, 1)
      assert.equal(m.rows[0].role, 'owner')
      assert.equal(m.rows[0].status, 'active')
      assert.equal((await owner.query('select 1 from expense_categories where tenant_id=$1', [aliceTenantId])).rowCount! > 0, true)
    })
    await check('the onboarding row is linked to the workspace; the user now resolves to the dashboard', async () => {
      const p = await owner.query('select tenant_id from onboarding_progress where user_id=$1', [alice.id])
      assert.equal(p.rows[0].tenant_id, aliceTenantId)
      const d = await svc.resolveOnboardingFor({ id: alice.id, isPlatformAdmin: false })
      assert.deepEqual(d, { step: 'dashboard', tenantId: aliceTenantId, slug: aliceSlug })
    })
    await check('the demo clock was written by the database: exactly 600 seconds, starting at creation', async () => {
      const d = await owner.query<{ secs: number; since_start: number; started_at: Date; expires_at: Date }>(
        `select extract(epoch from (expires_at - started_at))::float as secs,
                extract(epoch from (now() - started_at))::float as since_start, started_at, expires_at
           from workspace_demos where tenant_id=$1`,
        [aliceTenantId],
      )
      assert.equal(d.rowCount, 1)
      assert.equal(Math.round(d.rows[0].secs), 600)
      assert.ok(d.rows[0].since_start >= 0 && d.rows[0].since_start < 60, `started ${d.rows[0].since_start}s ago`)
      firstExpiry = d.rows[0].expires_at.toISOString()
    })
    await check('sample data from the SAME seeding path: resources, hours, customers with notes, a menu', async () => {
      const q = async (t: string) => (await owner.query<{ n: number }>(`select count(*)::int as n from ${t} where tenant_id=$1`, [aliceTenantId])).rows[0].n
      assert.equal(await q('resources'), INDUSTRY_SAMPLE.gaming_cafe.resources.length)
      assert.equal(await q('resource_types'), INDUSTRY_SAMPLE.gaming_cafe.resourceTypes.length)
      assert.equal(await q('customers'), INDUSTRY_SAMPLE.gaming_cafe.customers.length)
      assert.equal(await q('working_hours'), 7)
      assert.ok((await q('customer_notes')) > 0)
      assert.ok((await q('menu_items')) > 0)
      // The tags column took a real text[] through the drizzle adapter.
      const tags = await owner.query<{ tags: string[] }>(`select tags from customers where tenant_id=$1 and name='Asha Iyer'`, [aliceTenantId])
      assert.deepEqual(tags.rows[0].tags, ['VIP', 'Regular'])
    })
    await check('sample data is isolated: no subscription, invoice, payment or booking was created for the demo', async () => {
      for (const t of ['tenant_subscriptions', 'platform_invoices', 'bookings']) {
        assert.equal((await owner.query(`select 1 from ${t} where tenant_id=$1`, [aliceTenantId])).rowCount, 0, t)
      }
    })

    // ══ 6. idempotency & concurrency ════════════════════════════════════════
    section('workspace creation is idempotent')
    await check('creating again returns the SAME workspace, no second tenant/membership, and does NOT restart the clock', async () => {
      const again = await onboarding.createWorkspace()
      assert.equal(again.ok, true)
      assert.ok(new URL(again.redirectUrl!).hostname.startsWith(`${aliceSlug}.`))
      assert.equal((await owner.query('select 1 from tenants where slug=$1', [aliceSlug])).rowCount, 1)
      assert.equal((await owner.query('select 1 from memberships where user_id=$1', [alice.id])).rowCount, 1)
      const d = await owner.query<{ expires_at: Date }>('select expires_at from workspace_demos where tenant_id=$1', [aliceTenantId])
      assert.equal(d.rowCount, 1)
      assert.equal(d.rows[0].expires_at.toISOString(), firstExpiry, 'expiry unchanged')
    })
    await check('after creation the business details can no longer be re-saved into a second workspace', async () => {
      const r = await onboarding.saveBusiness(saved(slugFor('alice2')))
      assert.equal(r.ok, true)
      assert.equal(r.next, '/onboarding/continue')
      assert.equal((await owner.query('select 1 from tenants where slug=$1', [slugFor('alice2')])).rowCount, 0)
    })
    await check('8 concurrent creates (double-click / two tabs) → exactly ONE tenant, ONE membership, ONE demo clock', async () => {
      const carol = await mkUser('carol')
      await svc.saveBusinessDetails(carol.id, { businessName: 'Carol Cafe', industry: 'restaurant', contactPhone: '+919811111111', city: 'Pune', address: null, slug: slugFor('carol') })
      const results = await Promise.all(Array.from({ length: 8 }, () => svc.createWorkspaceForUser(carol.id)))
      for (const r of results) track(r.tenantId)
      assert.equal(results.filter((r) => r.created).length, 1, 'exactly one call created it')
      assert.equal(new Set(results.map((r) => r.tenantId)).size, 1, 'every call returned the same workspace')
      assert.equal((await owner.query('select 1 from tenants where slug=$1', [slugFor('carol')])).rowCount, 1)
      assert.equal((await owner.query('select 1 from memberships where user_id=$1', [carol.id])).rowCount, 1)
      assert.equal((await owner.query('select 1 from workspace_demos where tenant_id=$1', [results[0].tenantId])).rowCount, 1)
      assert.equal((await owner.query('select 1 from branches where tenant_id=$1', [results[0].tenantId])).rowCount, 1)
    })
    await check('two different people racing for the SAME address: one wins, the loser gets a slug error and NOTHING is left behind', async () => {
      const [dan, erin] = [await mkUser('dan'), await mkUser('erin')]
      const slug = slugFor('race')
      for (const u of [dan, erin]) await svc.saveBusinessDetails(u.id, { businessName: 'Race Co', industry: 'other', contactPhone: '+919822222222', city: 'Goa', address: null, slug })
      const settled = await Promise.allSettled([svc.createWorkspaceForUser(dan.id), svc.createWorkspaceForUser(erin.id)])
      const won = settled.filter((s) => s.status === 'fulfilled') as Array<PromiseFulfilledResult<{ tenantId: string }>>
      const lost = settled.filter((s) => s.status === 'rejected') as PromiseRejectedResult[]
      assert.equal(won.length, 1)
      assert.equal(lost.length, 1)
      assert.ok(lost[0].reason instanceof svc.OnboardingError)
      assert.equal((lost[0].reason as InstanceType<typeof svc.OnboardingError>).field, 'slug')
      track(won[0].value.tenantId)
      assert.equal((await owner.query('select 1 from tenants where slug=$1', [slug])).rowCount, 1)
      const loserId = won[0].value.tenantId === (await owner.query('select tenant_id from onboarding_progress where user_id=$1', [dan.id])).rows[0].tenant_id ? erin.id : dan.id
      const lp = await owner.query('select tenant_id from onboarding_progress where user_id=$1', [loserId])
      assert.equal(lp.rows[0].tenant_id, null, 'loser has no workspace and no half-written link')
      assert.equal((await owner.query('select 1 from memberships where user_id=$1', [loserId])).rowCount, 0)
    })
    await check('creating with no saved business details is refused and creates nothing', async () => {
      const zed = await mkUser('zed')
      as(zed)
      const r = await onboarding.createWorkspace()
      assert.match(r.error ?? '', /business details/i)
      assert.equal(r.next, '/onboarding/business')
      assert.equal((await owner.query('select 1 from memberships where user_id=$1', [zed.id])).rowCount, 0)
      as(alice)
    })

    // ══ 7. every industry gets its own sample data ══════════════════════════
    section('every supported industry creates a populated workspace')
    for (const industry of INDUSTRY_VALUES) {
      await check(`${industry}: workspace, branch, owner, resources, customers${INDUSTRY_SAMPLE[industry].menu ? ', menu' : ''}`, async () => {
        const u = await mkUser(`ind-${industry}`.replace(/_/g, ''))
        const slug = slugFor(`i-${industry.replace(/_/g, '')}`)
        await svc.saveBusinessDetails(u.id, { businessName: `Biz ${industry}`, industry, contactPhone: '+919833333333', city: 'Delhi', address: null, slug })
        const w = await svc.createWorkspaceForUser(u.id)
        track(w.tenantId)
        const q = async (t: string) => (await owner.query<{ n: number }>(`select count(*)::int as n from ${t} where tenant_id=$1`, [w.tenantId])).rows[0].n
        assert.equal((await owner.query('select industry from tenants where id=$1', [w.tenantId])).rows[0].industry, industry)
        assert.equal(await q('resources'), INDUSTRY_SAMPLE[industry].resources.length)
        assert.equal(await q('customers'), INDUSTRY_SAMPLE[industry].customers.length)
        if (INDUSTRY_SAMPLE[industry].menu) assert.ok((await q('menu_items')) > 0)
        assert.equal(await q('workspace_demos'), 1)
      })
    }

    // ══ 8. the clock is server-authoritative ════════════════════════════════
    section('the demo clock is server-authoritative')
    await check('readDemoState: active, time left measured by the DB clock (just under 10 minutes)', async () => {
      const s = await readDemoState(ownerDb, aliceTenantId)
      assert.equal(s.kind, 'active')
      if (s.kind === 'active') assert.ok(s.remainingMs > 0 && s.remainingMs <= 600_000, `${s.remainingMs}`)
    })
    await check('the clock is IMMUTABLE in the database: moving expires_at / started_at / duration is refused', async () => {
      for (const set of ["expires_at = now() + interval '1 day'", "started_at = now()", 'duration_seconds = 86400']) {
        await assert.rejects(owner.query(`update workspace_demos set ${set} where tenant_id=$1`, [aliceTenantId]), /clock is immutable/)
      }
      const d = await owner.query<{ expires_at: Date }>('select expires_at from workspace_demos where tenant_id=$1', [aliceTenantId])
      assert.equal(d.rows[0].expires_at.toISOString(), firstExpiry)
    })
    await check('deleting the demo row is the only way to "restart" it — and the member (arena_app) cannot do that or write it at all', async () => {
      await deniedBy(withUser(alice.id, (tx) => tx.execute(sql`update workspace_demos set converted_at = now() where tenant_id = ${aliceTenantId}`)))
      await deniedBy(withUser(alice.id, (tx) => tx.execute(sql`delete from workspace_demos where tenant_id = ${aliceTenantId}`)))
      await deniedBy(withUser(alice.id, (tx) => tx.execute(sql`insert into workspace_demos (tenant_id, expires_at, duration_seconds) values (${aliceTenantId}, now() + interval '1 day', 600)`)))
      assert.equal((await owner.query('select 1 from workspace_demos where tenant_id=$1', [aliceTenantId])).rowCount, 1, 'still there, unchanged')
    })
    await check('RLS: a member reads their own workspace clock; a stranger sees nothing; onboarding/handoff tables are owner-only', async () => {
      const own = await withUser(alice.id, (tx) => tx.select().from(workspaceDemos))
      assert.deepEqual(own.map((r) => r.tenantId), [aliceTenantId])
      const stranger = await mkUser('stranger')
      assert.equal((await withUser(stranger.id, (tx) => tx.select().from(workspaceDemos))).length, 0)
      await deniedBy(withUser(alice.id, (tx) => tx.select().from(onboardingProgress)))
      await deniedBy(withUser(alice.id, (tx) => tx.select().from(authHandoffs)))
    })
    await check('the countdown action reports the server\'s answer for the caller\'s own workspace', async () => {
      as(alice)
      onHost(aliceSlug)
      const c = await getDemoClock()
      assert.equal(c.status, 'active')
      if (c.status === 'active') assert.ok(c.remainingMs > 0 && c.remainingMs <= 600_000)
      onHost(null)
    })
    await check('the active demo grants the whole product (top-tier entitlements) while keeping plan: null', async () => {
      const e = await readEntitlements(ownerDb, aliceTenantId)
      assert.equal(e.plan, null)
      assert.equal(e.entitlements['module.payroll'], true)
      assert.equal(e.entitlements['module.kitchen'], true)
      assert.equal(e.entitlements['max_branches'], 7)
    })

    // ══ 9. expiry & locking ═════════════════════════════════════════════════
    section('expiry locks the workspace; nothing is deleted')
    // A workspace whose demo window has already run out. The immutable-clock trigger forbids UPDATES, so this is a
    // direct INSERT of an already-elapsed window against a tenant provisioned the ordinary way.
    const lockedSlug = slugFor('locked')
    const lockedOwner = await provisionTenant({ companyName: 'Expired Co', slug: lockedSlug, industry: 'gaming_cafe', currency: 'INR', timezone: 'Asia/Kolkata', ownerEmail: emailFor('lockedowner'), ownerName: 'Locked Owner', ownerPassword: 'lockedpass123', status: 'trial' })
    track(lockedOwner.tenantId)
    createdUsers.push(lockedOwner.userId)
    await owner.query(`insert into customers (tenant_id, phone, name) values ($1,'+919800000001','Kept Customer')`, [lockedOwner.tenantId])
    await owner.query(`insert into workspace_demos (tenant_id, started_at, expires_at, duration_seconds) values ($1, now() - interval '11 minutes', now() - interval '1 minute', 600)`, [lockedOwner.tenantId])
    const lockedSession = randomBytes(32).toString('hex')
    await ownerDb.insert(sessions).values({ id: sha(lockedSession), userId: lockedOwner.userId, expiresAt: new Date(Date.now() + 3600_000) })

    await check('readDemoState → locked once the stored expiry has passed', async () => {
      assert.equal((await readDemoState(ownerDb, lockedOwner.tenantId)).kind, 'locked')
    })
    await check('a refresh / logout / login / another browser cannot restart it: the verdict is re-read from the same stored row', async () => {
      for (let i = 0; i < 3; i++) assert.equal((await readDemoState(ownerDb, lockedOwner.tenantId)).kind, 'locked')
      assert.equal((await owner.query('select 1 from workspace_demos where tenant_id=$1', [lockedOwner.tenantId])).rowCount, 1)
    })
    await check('entitlements grant NOTHING after expiry (fail-closed, independent of the layout)', async () => {
      assert.deepEqual((await readEntitlements(ownerDb, lockedOwner.tenantId)).entitlements, {})
    })
    await check('the real context carries the lock; requireContext / requireOwner refuse EVERYTHING by default', async () => {
      g.__ARENA_TEST_SESSION = lockedSession
      onHost(lockedSlug)
      const ctx = await getActiveContext()
      assert.equal(ctx?.demo?.kind, 'locked')
      await assert.rejects(requireContext(), (e: Error) => e instanceof AuthError && e.message === DEMO_LOCKED_MESSAGE)
      await assert.rejects(requireOwner(), (e: Error) => e instanceof AuthError && e.message === DEMO_LOCKED_MESSAGE)
    })
    await check('…except the billing actions, which opt in with allowLocked so the owner can purchase a plan', async () => {
      assert.equal((await requireOwner({ allowLocked: true })).tenant.slug, lockedSlug)
      assert.equal((await requireContext({ allowLocked: true })).tenant.slug, lockedSlug)
    })
    await check('a REAL server action is refused on a locked workspace (no read-only mode, no crafted-POST bypass)', async () => {
      const { createCustomer } = await import('../lib/actions/customers')
      const r = await (createCustomer as unknown as (i: unknown) => Promise<{ error?: string }>)({ name: 'Sneaky', phone: '+919800000002' })
      assert.ok(r && typeof r.error === 'string' && /demo has ended|plan/i.test(r.error), JSON.stringify(r))
      assert.equal((await owner.query(`select 1 from customers where tenant_id=$1 and name='Sneaky'`, [lockedOwner.tenantId])).rowCount, 0)
    })
    await check('the lock never deletes anything: the workspace\'s data is untouched', async () => {
      assert.equal((await owner.query(`select 1 from customers where tenant_id=$1 and name='Kept Customer'`, [lockedOwner.tenantId])).rowCount, 1)
      assert.equal((await owner.query('select 1 from tenants where id=$1', [lockedOwner.tenantId])).rowCount, 1)
    })
    await check('the countdown action tells a locked workspace it is locked', async () => {
      assert.deepEqual(await getDemoClock(), { status: 'locked' })
    })
    await check('an active-demo workspace is NOT refused by the guards', async () => {
      as(alice)
      onHost(aliceSlug)
      assert.equal((await requireOwner()).tenant.slug, aliceSlug)
      onHost(null)
    })
    await check('a workspace that is not a demo at all (admin-created) is unaffected: no clock, never locked', async () => {
      const plain = await provisionTenant({ companyName: 'Plain Co', slug: slugFor('plain'), industry: 'other', currency: 'INR', timezone: 'Asia/Kolkata', ownerEmail: emailFor('plainowner'), ownerName: 'Plain', ownerPassword: 'plainpass123' })
      track(plain.tenantId)
      createdUsers.push(plain.userId)
      assert.equal((await readDemoState(ownerDb, plain.tenantId)).kind, 'none')
      assert.deepEqual((await readEntitlements(ownerDb, plain.tenantId)).entitlements, {}, 'no plan → no entitlements, exactly as before')
    })

    // ══ 10. purchase → restoration ══════════════════════════════════════════
    section('purchase restores the SAME workspace with its data')
    const before = {
      customers: (await owner.query('select count(*)::int as n from customers where tenant_id=$1', [lockedOwner.tenantId])).rows[0].n,
      tenantId: lockedOwner.tenantId,
    }
    const sub = await subscribeTenantToPlan({ tenantId: lockedOwner.tenantId, planId: topPlanId, billingPeriod: 'monthly' }, gateway)
    await check('starting checkout is NOT a payment: the workspace stays locked while the subscription is merely trialing', async () => {
      const row = await owner.query('select status, gateway_subscription_id from tenant_subscriptions where tenant_id=$1', [lockedOwner.tenantId])
      assert.equal(row.rows[0].status, 'trialing')
      assert.ok(row.rows[0].gateway_subscription_id)
      assert.equal((await readDemoState(ownerDb, lockedOwner.tenantId)).kind, 'locked')
      g.__ARENA_TEST_SESSION = lockedSession
      onHost(lockedSlug)
      await assert.rejects(requireContext(), AuthError)
    })
    const paymentId = `pay_${randomBytes(8).toString('hex')}`
    const body = JSON.stringify({
      event: 'subscription.charged',
      payload: {
        subscription: { entity: { id: sub.gatewaySubscriptionId, status: 'active', current_start: Math.floor(Date.now() / 1000), current_end: Math.floor(Date.now() / 1000) + 30 * 86400 } },
        payment: { entity: { id: paymentId, amount: 150000, currency: 'INR', status: 'captured' } },
      },
    })
    const post = (b: string, secret = PLATFORM_SECRET) =>
      webhookPOST(new NextRequest('http://localhost/api/webhooks/platform-razorpay', { method: 'POST', body: b, headers: { 'x-razorpay-signature': createHmac('sha256', secret).update(b, 'utf8').digest('hex'), 'content-type': 'application/json' } }))
    await check('a forged (badly signed) webhook unlocks nothing', async () => {
      const r = await post(body, 'wrong-secret')
      assert.ok(r.status === 400 || r.status === 401)
      assert.equal((await readDemoState(ownerDb, lockedOwner.tenantId)).kind, 'locked')
    })
    await check('the verified charge webhook → subscription active → the workspace is unlocked', async () => {
      assert.equal((await post(body)).status, 200)
      assert.equal((await readDemoState(ownerDb, lockedOwner.tenantId)).kind, 'none')
      g.__ARENA_TEST_SESSION = lockedSession
      onHost(lockedSlug)
      const ctx = await requireContext()
      assert.equal(ctx.tenant.id, lockedOwner.tenantId)
    })
    await check('…it is the SAME workspace with the SAME data — no second tenant, nothing lost', async () => {
      assert.equal((await owner.query('select 1 from tenants where slug=$1', [lockedSlug])).rowCount, 1)
      assert.equal(before.tenantId, lockedOwner.tenantId)
      assert.equal((await owner.query('select count(*)::int as n from customers where tenant_id=$1', [lockedOwner.tenantId])).rows[0].n, before.customers)
    })
    await check('…and the plan\'s entitlements now apply (the demo grant is gone, the paid plan is real)', async () => {
      const e = await readEntitlements(ownerDb, lockedOwner.tenantId)
      assert.equal(e.plan?.id, topPlanId)
      assert.equal(e.entitlements['module.payroll'], true)
    })
    await check('the conversion is remembered: if the paid plan later lapses the workspace falls back to the ordinary no-plan state, NOT the demo wall', async () => {
      await new Promise((r) => setTimeout(r, 400)) // the conversion stamp is written fire-and-forget on first sighting
      const c = await owner.query('select converted_at from workspace_demos where tenant_id=$1', [lockedOwner.tenantId])
      assert.ok(c.rows[0].converted_at, 'converted_at set')
      await owner.query(`update tenant_subscriptions set status='cancelled', cancelled_at=now() where tenant_id=$1`, [lockedOwner.tenantId])
      assert.equal((await readDemoState(ownerDb, lockedOwner.tenantId)).kind, 'none')
      assert.deepEqual((await readEntitlements(ownerDb, lockedOwner.tenantId)).entitlements, {})
    })
    onHost(null)
    as(null)

    // ══ 11. handoff tokens ══════════════════════════════════════════════════
    section('cross-subdomain handoff tokens')
    const hUser = await mkUser('handoff')
    const hSlug = slugFor('hand')
    await svc.saveBusinessDetails(hUser.id, { businessName: 'Hand Off', industry: 'dance_studio', contactPhone: '+919844444444', city: 'Chennai', address: null, slug: hSlug })
    const hw = await svc.createWorkspaceForUser(hUser.id)
    track(hw.tenantId)
    const sessionCount = async (uid: string) => (await owner.query('select 1 from sessions where user_id=$1', [uid])).rowCount!

    await check('the raw token is never stored — only its SHA-256', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      assert.match(t, /^[0-9a-f]{64}$/)
      const rows = await owner.query('select token_hash from auth_handoffs where user_id=$1', [hUser.id])
      assert.ok(rows.rows.some((r) => r.token_hash === hashHandoffToken(t)))
      assert.ok(!rows.rows.some((r) => r.token_hash === t))
      await owner.query('delete from auth_handoffs where token_hash=$1', [hashHandoffToken(t)])
    })
    await check('a fresh token redeems ONCE for the right user + workspace; the second use is refused', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      assert.deepEqual(await redeemHandoff(t, hSlug), { userId: hUser.id, tenantId: hw.tenantId })
      assert.equal(await redeemHandoff(t, hSlug), null)
    })
    await check('5 concurrent redemptions of one token → exactly ONE succeeds (atomic single-use)', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      const results = await Promise.all(Array.from({ length: 5 }, () => redeemHandoff(t, hSlug)))
      assert.equal(results.filter(Boolean).length, 1)
    })
    await check('an EXPIRED token is refused (the database clock decides)', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      const ttl = await owner.query<{ s: number }>('select extract(epoch from (expires_at - created_at))::float as s from auth_handoffs where token_hash=$1', [hashHandoffToken(t)])
      assert.ok(ttl.rows[0].s <= 61 && ttl.rows[0].s >= 59, `ttl ${ttl.rows[0].s}`)
      await owner.query(`update auth_handoffs set expires_at = now() - interval '1 second' where token_hash=$1`, [hashHandoffToken(t)])
      assert.equal(await redeemHandoff(t, hSlug), null)
    })
    await check('a token is bound to ONE workspace: any other host refuses it, and the refusal does not burn it', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      assert.equal(await redeemHandoff(t, slugFor('elsewhere')), null)
      assert.notEqual(await redeemHandoff(t, hSlug), null)
    })
    await check('unknown, malformed and empty tokens are refused', async () => {
      assert.equal(await redeemHandoff(randomBytes(32).toString('hex'), hSlug), null)
      assert.equal(await redeemHandoff('not-a-token', hSlug), null)
      assert.equal(await redeemHandoff('', hSlug), null)
      assert.equal(await redeemHandoff("' or 1=1 --", hSlug), null)
    })
    await check('a user who is no longer an ACTIVE member cannot ride an old token', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      await owner.query(`update memberships set status='disabled' where tenant_id=$1 and user_id=$2`, [hw.tenantId, hUser.id])
      assert.equal(await redeemHandoff(t, hSlug), null)
      await owner.query(`update memberships set status='active' where tenant_id=$1 and user_id=$2`, [hw.tenantId, hUser.id])
    })
    const req = (host: string, token: string | null) => new NextRequest(`http://${host}/auth/handoff${token ? `?token=${token}` : ''}`, { headers: { host } })
    await check('the route: a valid token on the workspace host creates that host\'s own session and lands on /dashboard', async () => {
      onHost(hSlug)
      as(null)
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      const before = await sessionCount(hUser.id)
      const res = await handoffRoute.GET(req(`${hSlug}.lvh.me:3000`, t))
      assert.equal(res.status, 307)
      assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard')
      assert.equal(new URL(res.headers.get('location')!).host, `${hSlug}.lvh.me:3000`, 'stays on the workspace host')
      assert.equal(res.headers.get('cache-control'), 'no-store')
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(await sessionCount(hUser.id), before + 1, 'a session was created')
    })
    await check('the route: replaying the same token → login page, no new session', async () => {
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      await handoffRoute.GET(req(`${hSlug}.lvh.me:3000`, t))
      const before = await sessionCount(hUser.id)
      const res = await handoffRoute.GET(req(`${hSlug}.lvh.me:3000`, t))
      assert.equal(new URL(res.headers.get('location')!).pathname, '/login')
      assert.equal(await sessionCount(hUser.id), before)
    })
    await check('the route: on the ROOT domain (no workspace) a token is refused and not consumed', async () => {
      onHost(null)
      const t = await mintHandoff({ userId: hUser.id, tenantId: hw.tenantId })
      const before = await sessionCount(hUser.id)
      const res = await handoffRoute.GET(req('lvh.me:3000', t))
      assert.equal(new URL(res.headers.get('location')!).pathname, '/login')
      assert.equal(await sessionCount(hUser.id), before)
      assert.notEqual(await redeemHandoff(t, hSlug), null, 'still redeemable on the right host')
    })
    await check('the route: a missing token → login', async () => {
      onHost(hSlug)
      const res = await handoffRoute.GET(req(`${hSlug}.lvh.me:3000`, null))
      assert.equal(new URL(res.headers.get('location')!).pathname, '/login')
      onHost(null)
    })

    // ══ 12. /onboarding/continue — the one door ═════════════════════════════
    section('/onboarding/continue resolves from the database, never from the URL')
    const cont = (host = 'lvh.me:3000') => continueRoute.GET(new NextRequest(`http://${host}/onboarding/continue?next=https://evil.example`, { headers: { host } }))
    await check('signed out → login', async () => {
      as(null)
      onHost(null)
      assert.equal(new URL((await cont()).headers.get('location')!).pathname, '/login')
    })
    await check('Scenario A: no business details → /onboarding/business', async () => {
      const u = await mkUser('cont-a')
      as(u)
      assert.equal(new URL((await cont()).headers.get('location')!).pathname, '/onboarding/business')
    })
    await check('Scenario C: details saved → /onboarding/workspace', async () => {
      const u = await mkUser('cont-c')
      await svc.saveBusinessDetails(u.id, { businessName: 'C Co', industry: 'other', contactPhone: '+919855555555', city: 'Kochi', address: null, slug: slugFor('contc') })
      as(u)
      assert.equal(new URL((await cont()).headers.get('location')!).pathname, '/onboarding/workspace')
    })
    await check('Scenario B: has a workspace → a handoff URL on THEIR subdomain (and the evil ?next= is ignored)', async () => {
      as(hUser)
      const loc = new URL((await cont()).headers.get('location')!)
      assert.ok(loc.hostname.startsWith(`${hSlug}.`), loc.hostname)
      assert.equal(loc.pathname, '/auth/handoff')
      assert.match(loc.searchParams.get('token') ?? '', /^[0-9a-f]{64}$/)
    })
    await check('the minted token from /continue actually signs them in on the subdomain', async () => {
      as(hUser)
      const loc = new URL((await cont()).headers.get('location')!)
      onHost(hSlug)
      const res = await handoffRoute.GET(req(loc.host, loc.searchParams.get('token')))
      assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard')
      onHost(null)
    })
    await check('on a workspace subdomain it just means "the dashboard"', async () => {
      onHost(hSlug)
      assert.equal(new URL((await cont(`${hSlug}.lvh.me:3000`)).headers.get('location')!).pathname, '/dashboard')
      onHost(null)
    })
    await check('a platform admin is sent to the admin panel, not onboarding', async () => {
      const adm = await mkUser('platadmin', { admin: true })
      as(adm)
      assert.equal(new URL((await cont()).headers.get('location')!).pathname, '/admin')
    })

    // ══ 13. existing authentication ═════════════════════════════════════════
    section('REGRESSION — existing login still works')
    const fd = (email: string, password: string, next?: string) => {
      const f = new FormData()
      f.set('email', email)
      f.set('password', password)
      if (next) f.set('next', next)
      return f
    }
    const loginTarget = async (f: FormData) => redirectOf(() => login({}, f))
    await check('wrong password → the same generic error, no redirect, no session', async () => {
      onHost(null)
      const r = await login({}, fd(hUser.email, 'nope-nope-1'))
      assert.equal(r.error, 'Invalid email or password.')
    })
    await check('root domain: an owner is sent through the onboarding door (→ dashboard); admins still go to /admin', async () => {
      onHost(null)
      assert.equal(await loginTarget(fd(hUser.email, 'onboard-pass-1')), '/onboarding/continue')
      const adm = await mkUser('loginadmin', { admin: true })
      assert.equal(await loginTarget(fd(adm.email, 'onboard-pass-1')), '/admin')
    })
    await check('root domain: a valid same-site ?next= (the Book-a-demo return trip) is still honoured; an off-site one is not', async () => {
      assert.equal(await loginTarget(fd(hUser.email, 'onboard-pass-1', '/?demo=1')), '/?demo=1')
      assert.equal(await loginTarget(fd(hUser.email, 'onboard-pass-1', '//evil.example')), '/onboarding/continue')
    })
    await check('on a workspace subdomain login still lands on /dashboard', async () => {
      onHost(hSlug)
      assert.equal(await loginTarget(fd(hUser.email, 'onboard-pass-1')), '/dashboard')
      onHost(null)
    })

    // ══ 14. the existing 14-day trial ═══════════════════════════════════════
    section('REGRESSION — the pricing-page 14-day trial is untouched')
    await check('selfServeSignup(trial) still makes a tenant + 14-day trialing sub, with NO demo clock and NO lock', async () => {
      const r = await selfServeSignup({ companyName: 'Trial Co', slug: slugFor('trial'), industry: 'gaming_cafe', currency: 'INR', timezone: 'Asia/Kolkata', ownerName: 'Trial Owner', ownerEmail: emailFor('trialowner'), ownerPassword: 'trialpass123', planId: topPlanId, billingPeriod: 'monthly', intent: 'trial' })
      track(r.tenantId)
      const u = await owner.query<{ id: string }>('select id from users where email=$1', [emailFor('trialowner')])
      createdUsers.push(u.rows[0].id)
      const s = await owner.query<{ status: string; days: number }>(`select status, extract(day from (current_period_end - current_period_start))::int as days from tenant_subscriptions where tenant_id=$1`, [r.tenantId])
      assert.equal(s.rows[0].status, 'trialing')
      assert.equal(s.rows[0].days, 14)
      assert.equal((await owner.query('select 1 from workspace_demos where tenant_id=$1', [r.tenantId])).rowCount, 0)
      assert.equal((await readDemoState(ownerDb, r.tenantId)).kind, 'none')
      assert.equal((await readEntitlements(ownerDb, r.tenantId)).plan?.id, topPlanId)
    })
  } finally {
    // ── cleanup: only what this run created ──────────────────────────────────
    await owner.query('delete from auth_handoffs where tenant_id = any($1)', [createdTenants]).catch(() => undefined)
    await owner.query('delete from tenant_subscriptions where tenant_id = any($1)', [createdTenants]).catch(() => undefined)
    await owner.query('delete from platform_invoices where tenant_id = any($1)', [createdTenants]).catch(() => undefined)
    await owner.query('delete from tenants where id = any($1)', [createdTenants]).catch((e) => console.log('cleanup tenants:', e.message))
    await owner.query('delete from users where id = any($1)', [createdUsers]).catch((e) => console.log('cleanup users:', e.message))
    await owner.query('delete from users where email like $1', [`%.${tag}@%`]).catch(() => undefined)
    await owner.query('delete from plan_entitlements where plan_id = any($1)', [planIds]).catch(() => undefined)
    await owner.query('delete from plans where id = any($1)', [planIds]).catch((e) => console.log('cleanup plans:', e.message))
    await owner.end()
    // Nothing of ours is left behind.
    void eq
    void tenants
    void memberships
    void branches
  }

  console.log(`\nonboarding: ${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
