/**
 * Public table reservations are NOT plan-gated: a restaurant whose plan lacks
 * `module.table_reservations` still serves the storefront reservation picker as
 * long as the venue itself opened it (reservation_settings.enabled +
 * public_enabled). The settings switch and the restaurant-only rule still bite.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-public-reservations-no-module.ts
 *
 * The tenant is deliberately NOT entitled (no entitleTenant()): entitlement
 * enforcement is fail-closed, so it has no modules at all.
 */
import { Pool } from 'pg'
import { loadEnv } from './env'

let pass = 0,
  fail = 0
const check = (l: string, c: boolean, detail?: unknown) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}`)
  if (!c && detail !== undefined) console.log('   ', detail)
  if (c) pass++
  else fail++
}

async function main() {
  loadEnv()
  const owner = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const { getPublicReservationTimes } = await import('../lib/actions/public-reservations')
  const { hasPublicEntitlement } = await import('../lib/platform/entitlement-guard')

  const slug = 'resv-no-module'
  const setup = async (industry: string) => {
    const t = await owner.query<{ id: string }>(
      `insert into tenants (slug,name,status,timezone,industry) values ($1,$2,'active','Asia/Kolkata',$3)
       on conflict (slug) do update set industry=excluded.industry, status='active' returning id`,
      [slug, `${slug} co`, industry],
    )
    const tenantId = t.rows[0].id
    const b = await owner.query<{ id: string }>(
      `insert into branches (tenant_id,name,is_primary) values ($1,'Main',true)
       on conflict (tenant_id,name) do update set is_primary=true returning id`,
      [tenantId],
    )
    for (let d = 0; d < 7; d++) {
      await owner.query(
        `insert into working_hours (tenant_id,branch_id,day_of_week,open_time,close_time,is_closed,open_24h)
         values ($1,$2,$3,'00:00','23:59',false,true)
         on conflict (branch_id,day_of_week) do update set open_24h=true, is_closed=false`,
        [tenantId, b.rows[0].id, d],
      )
    }
    const rt = await owner.query<{ id: string }>(
      `insert into resource_types (tenant_id,name,hourly_rate) values ($1,'Table','0')
       on conflict (tenant_id,name) do update set hourly_rate='0' returning id`,
      [tenantId],
    )
    await owner.query(
      `insert into resources (tenant_id,branch_id,resource_type_id,name,sort_order) values ($1,$2,$3,'T1',1)
       on conflict do nothing`,
      [tenantId, b.rows[0].id, rt.rows[0].id],
    )
    return tenantId
  }
  const setSettings = async (tenantId: string, enabled: boolean, publicEnabled: boolean) => {
    await owner.query('delete from reservation_settings where tenant_id=$1', [tenantId])
    await owner.query(
      `insert into reservation_settings (tenant_id,enabled,public_enabled,no_show_grace_minutes,walkin_buffer_minutes,max_party_size,default_duration_minutes,waitlist_enabled)
       values ($1,$2,$3,15,45,12,90,false)`,
      [tenantId, enabled, publicEnabled],
    )
  }
  const asVisitor = () => {
    ;(globalThis as Record<string, unknown>).__ARENA_TEST_HEADERS = { 'x-tenant-slug': slug, 'x-forwarded-for': '203.0.113.7' }
  }
  const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10)

  try {
    const tenantId = await setup('restaurant')
    asVisitor()
    check('fixture tenant has NO module.table_reservations', !(await hasPublicEntitlement(tenantId, 'module.table_reservations')))

    await setSettings(tenantId, true, true)
    const open = await getPublicReservationTimes({ date: tomorrow, partySize: 2 })
    check('enabled + public_enabled, no plan module: picker is served', !open.error && Array.isArray(open.options), open)
    check('…with real start options', (open.options?.length ?? 0) > 0, open)
    check('…and the venue max party size', open.maxPartySize === 12, open)

    await setSettings(tenantId, true, false)
    const closed = await getPublicReservationTimes({ date: tomorrow, partySize: 2 })
    check('public_enabled off: still refused (venue setting honoured)', Boolean(closed.error) && !closed.options, closed)

    await setSettings(tenantId, false, true)
    const off = await getPublicReservationTimes({ date: tomorrow, partySize: 2 })
    check('reservations disabled: still refused', Boolean(off.error) && !off.options, off)

    await setSettings(tenantId, true, true)
    const big = await getPublicReservationTimes({ date: tomorrow, partySize: 50 })
    check('party above the venue limit: still refused', Boolean(big.error), big)

    await setup('gaming_cafe')
    const wrong = await getPublicReservationTimes({ date: tomorrow, partySize: 2 })
    check('a non-restaurant tenant: still refused', Boolean(wrong.error) && !wrong.options, wrong)
  } finally {
    ;(globalThis as Record<string, unknown>).__ARENA_TEST_HEADERS = undefined
    await owner.end()
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
