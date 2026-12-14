/**
 * Seeds a fully-populated RECORDING STUDIO tenant for live demos.
 *
 *   npm run seed:studio   (idempotent — safe to re-run; bookings are only
 *                          inserted once, on the first run)
 *
 * Creates tenant "Harmony Recording Studio" (subdomain: harmony-studio) with:
 *   - Owner / manager / receptionist logins (all password: demo1234)
 *   - 3 resource types, 5 resources, 7 setups, add-ons, holiday rates
 *   - 18% GST on resources, working hours, 6 customers with tags + notes
 *   - 10 bookings across the past and future (completed, confirmed, cancelled, no-show)
 *   - Enterprise plan subscription (so no plan limit blocks the demo)
 *
 * Connects as the OWNER role (bypasses RLS) — same as scripts/seed-demo.ts.
 * Requires the platform plans to exist (run `npm run seed:demo` once first).
 */
import { Client } from 'pg'
import { hash } from '@node-rs/argon2'
import { loadEnv } from './env'
import { DEFAULT_EXPENSE_CATEGORIES } from '../lib/expenses/defaults'

const ARGON = { memoryCost: 19456, timeCost: 2, outputLen: 32, parallelism: 1 } as const
const SLUG = 'harmony-studio'
const PASSWORD = 'demo1234'
const GST = 18

/** Today's calendar date in India (the tenant's timezone), shifted by `offset` days. */
function istDate(offset: number): { iso: string; dow: number; compact: string } {
  const ist = new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000)
  const iso = ist.toISOString().slice(0, 10)
  return { iso, dow: ist.getUTCDay(), compact: iso.replaceAll('-', '') }
}
const hh = (h: number) => String(h).padStart(2, '0')

async function main() {
  loadEnv()
  const url = process.env.DATABASE_URL_OWNER
  if (!url) throw new Error('DATABASE_URL_OWNER is not set in .env.local')

  const db = new Client({ connectionString: url })
  await db.connect()

  try {
    await db.query('begin')

    // 1. Tenant + branch
    const tenantId = (
      await db.query<{ id: string }>(
        `insert into public.tenants (slug, name, industry, status)
         values ($1, 'Harmony Recording Studio', 'recording_studio', 'active')
         on conflict (slug) do update set name = excluded.name
         returning id`,
        [SLUG],
      )
    ).rows[0].id
    const branchId = (
      await db.query<{ id: string }>(
        `insert into public.branches (tenant_id, name, is_primary, address)
         values ($1, 'Main Branch', true, '12 Music Lane, Bandra West, Mumbai')
         on conflict (tenant_id, name) do update set is_primary = true
         returning id`,
        [tenantId],
      )
    ).rows[0].id
    console.log('✓ tenant + branch')

    // 2. Staff logins
    const passwordHash = await hash(PASSWORD, ARGON)
    async function member(email: string, name: string, role: string): Promise<string> {
      const u = await db.query<{ id: string }>(
        `insert into public.users (email, password_hash, full_name)
         values ($1, $2, $3)
         on conflict (email) do update set password_hash = excluded.password_hash
         returning id`,
        [email, passwordHash, name],
      )
      const m = await db.query<{ id: string }>(
        `insert into public.memberships (tenant_id, user_id, branch_id, role, status, full_name, email)
         values ($1, $2, $3, $4, 'active', $5, $6)
         on conflict (tenant_id, user_id)
         do update set role = excluded.role, status = 'active', full_name = excluded.full_name, email = excluded.email
         returning id`,
        [tenantId, u.rows[0].id, branchId, role, name, email],
      )
      return m.rows[0].id
    }
    const ownerId = await member('owner@harmony.test', 'Aarav Mehta', 'owner')
    await member('manager@harmony.test', 'Priya Nair', 'manager')
    await member('reception@harmony.test', 'Kabir Shah', 'receptionist')
    console.log('✓ owner, manager, receptionist')

    // 3. Tax — 18% GST on resources
    const taxId = (
      await db.query<{ id: string }>(
        `insert into public.tax_rates (tenant_id, name, percent, applies_to)
         values ($1, 'GST 18%', $2, 'resources')
         on conflict (tenant_id, name) do update set percent = excluded.percent
         returning id`,
        [tenantId, GST],
      )
    ).rows[0].id

    // 4. Resource types
    async function type(
      name: string, description: string, rate: number, weekend: number, buffer: number, capacity: number, color: string,
    ): Promise<string> {
      return (
        await db.query<{ id: string }>(
          `insert into public.resource_types
             (tenant_id, name, description, hourly_rate, weekend_rate, buffer_minutes, capacity, color, tax_rate_id)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           on conflict (tenant_id, name) do update set hourly_rate = excluded.hourly_rate
           returning id`,
          [tenantId, name, description, rate, weekend, buffer, capacity, color, taxId],
        )
      ).rows[0].id
    }
    const recType = await type('Recording Studio', 'Soundproof live room with a control room and full vocal booth.', 1200, 1500, 15, 6, '#6366f1')
    const podType = await type('Podcast Room', 'Compact treated room for podcasts, voice-overs and interviews.', 800, 1000, 10, 4, '#10b981')
    const mixType = await type('Mixing & Mastering Suite', 'Acoustically tuned suite for mixing and mastering.', 1500, 1500, 0, 3, '#f59e0b')
    console.log('✓ 3 resource types')

    // 5. Resources (the physical rooms)
    async function resource(typeId: string, name: string, sort: number, override: number | null, status = 'available', description = ''): Promise<string> {
      return (
        await db.query<{ id: string }>(
          `insert into public.resources
             (tenant_id, branch_id, resource_type_id, name, sort_order, hourly_rate_override, status, description)
           values ($1,$2,$3,$4,$5,$6,$7::resource_status,$8)
           on conflict (tenant_id, name) do update set status = excluded.status
           returning id`,
          [tenantId, branchId, typeId, name, sort, override, status, description || null],
        )
      ).rows[0].id
    }
    const studioA = await resource(recType, 'Studio A', 1, null, 'available', 'Our largest live room — fits a full band.')
    const studioB = await resource(recType, 'Studio B', 2, 1000, 'available', 'Cosy vocal room. Priced lower than the type default (rate override).')
    const pod1 = await resource(podType, 'Podcast Room 1', 3, null, 'available', 'Two-host setup with video lights.')
    await resource(podType, 'Podcast Room 2', 4, null, 'maintenance', 'Acoustic panels being replaced — blocked from booking.')
    const mixSuite = await resource(mixType, 'Mixing Suite', 5, null, 'available', 'Genelec monitoring, analog outboard.')
    console.log('✓ 5 resources (1 in maintenance, 1 with a rate override)')

    // 6. Setups — named priced packages on a room (studio industries only)
    const setups: Record<string, string> = {}
    async function setup(resourceId: string, name: string, rate: number, unit: 'hour' | 'day', sort: number) {
      const r = await db.query<{ id: string }>(
        `insert into public.resource_setups (tenant_id, resource_id, name, rate, rate_unit, sort_order)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (resource_id, name) do update set rate = excluded.rate, rate_unit = excluded.rate_unit
         returning id`,
        [tenantId, resourceId, name, rate, unit, sort],
      )
      setups[`${resourceId}:${name}`] = r.rows[0].id
    }
    await setup(studioA, 'Vocal Recording', 1500, 'hour', 1)
    await setup(studioA, 'Band Session', 2500, 'hour', 2)
    await setup(studioA, 'Full-Day Package', 12000, 'day', 3)
    await setup(studioB, 'Voice-over', 1000, 'hour', 1)
    await setup(studioB, 'Advertisement', 1800, 'hour', 2)
    await setup(pod1, 'Audio Podcast', 800, 'hour', 1)
    await setup(pod1, 'Video Podcast', 1400, 'hour', 2)
    console.log('✓ 7 setups')

    // 7. Add-ons (extras, stock pooled per branch)
    async function addon(typeId: string, name: string, rate: number, unit: 'hour' | 'day', stock: number, sort: number) {
      await db.query(
        `insert into public.resource_type_addons
           (tenant_id, branch_id, resource_type_id, name, rate, rate_unit, stock_quantity, sort_order)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (resource_type_id, branch_id, name) do update set rate = excluded.rate`,
        [tenantId, branchId, typeId, name, rate, unit, stock, sort],
      )
    }
    await addon(recType, 'Sound Engineer', 500, 'hour', 3, 1)
    await addon(recType, 'Extra Condenser Mic', 150, 'hour', 6, 2)
    await addon(recType, 'Guitar Amp (backline)', 800, 'day', 2, 3)
    await addon(podType, 'Extra Podcast Mic', 100, 'hour', 4, 1)
    console.log('✓ 4 add-ons')

    // 8. Holiday rates — a fixed price on one specific date
    for (const [typeId, offset, rate] of [
      [recType, 12, 2000], // Christmas-ish window ahead of today
      [recType, 45, 2200],
      [podType, 12, 1500],
    ] as const) {
      await db.query(
        `insert into public.holiday_rates (tenant_id, resource_type_id, date, rate)
         values ($1,$2,$3,$4)
         on conflict (resource_type_id, date) do update set rate = excluded.rate`,
        [tenantId, typeId, istDate(offset).iso, rate],
      )
    }
    console.log('✓ 3 holiday rates')

    // 9. Working hours — Mon–Sat 09:00–23:00, Sunday 10:00–20:00
    for (let dow = 0; dow < 7; dow++) {
      const [open, close] = dow === 0 ? ['10:00', '20:00'] : ['09:00', '23:00']
      await db.query(
        `insert into public.working_hours (tenant_id, branch_id, day_of_week, open_time, close_time, is_closed)
         values ($1,$2,$3,$4,$5,false)
         on conflict (branch_id, day_of_week) do update set open_time = excluded.open_time, close_time = excluded.close_time`,
        [tenantId, branchId, dow, open, close],
      )
    }
    console.log('✓ working hours')

    // 10. Customers with tags + staff notes (phones are E.164 — the table CHECK requires it)
    const customers = [
      { phone: '+919820011001', name: 'Rohan Desai', email: 'rohan@example.test', tags: ['Band', 'Regular'], tier: 'gold', notes: ['Lead singer of "Neon Tides". Books Studio A every second Saturday.'] },
      { phone: '+919820011002', name: 'Sneha Kulkarni', email: 'sneha@example.test', tags: ['Podcaster'], tier: 'silver', notes: ['Weekly podcast, usually Tuesday evenings. Needs the video setup.'] },
      { phone: '+919820011003', name: 'Imran Qureshi', email: null, tags: ['Voice-over'], tier: null, notes: [] },
      { phone: '+919820011004', name: 'Tara Fernandes', email: 'tara@example.test', tags: ['Singer-songwriter', 'VIP'], tier: 'gold', notes: ['Prefers Studio B. Allergic to dust — keep the vocal booth clean.'] },
      { phone: '+919820011005', name: 'Devansh Rao', email: 'devansh@example.test', tags: ['Producer'], tier: null, notes: ['Brings his own engineer; does not need the Sound Engineer add-on.'] },
      { phone: '+919820011006', name: 'Ananya Bose', email: null, tags: ['Student'], tier: null, notes: [] },
    ]
    const custId: Record<string, string> = {}
    for (const c of customers) {
      const r = await db.query<{ id: string }>(
        `insert into public.customers (tenant_id, phone, name, email, tags, membership_status)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (tenant_id, phone)
         do update set name = excluded.name, email = excluded.email, tags = excluded.tags, membership_status = excluded.membership_status
         returning id`,
        [tenantId, c.phone, c.name, c.email, c.tags, c.tier],
      )
      custId[c.name] = r.rows[0].id
      await db.query('delete from public.customer_notes where customer_id = $1', [r.rows[0].id])
      for (const body of c.notes) {
        await db.query(
          `insert into public.customer_notes (tenant_id, customer_id, body, created_by) values ($1,$2,$3,$4)`,
          [tenantId, r.rows[0].id, body, ownerId],
        )
      }
    }
    console.log('✓ 6 customers')

    // 11. Bookings — only on the first run, so re-running never duplicates them.
    const existing = await db.query('select 1 from public.bookings where tenant_id = $1 limit 1', [tenantId])
    if (existing.rowCount === 0) {
      type Status = 'completed' | 'confirmed' | 'cancelled' | 'no_show'
      const plan: Array<{
        day: number; start: number; hours: number; resource: string; resourceId: string
        typeName: string; baseRate: number; weekendRate: number | null
        setup?: [string, number]; customer: string; status: Status; source: 'walk_in' | 'staff' | 'online'; notes?: string
      }> = [
        { day: -14, start: 14, hours: 3, resource: 'Studio A', resourceId: studioA, typeName: 'Recording Studio', baseRate: 1200, weekendRate: 1500, setup: ['Band Session', 2500], customer: 'Rohan Desai', status: 'completed', source: 'staff' },
        { day: -10, start: 18, hours: 2, resource: 'Podcast Room 1', resourceId: pod1, typeName: 'Podcast Room', baseRate: 800, weekendRate: 1000, setup: ['Video Podcast', 1400], customer: 'Sneha Kulkarni', status: 'completed', source: 'online' },
        { day: -7, start: 11, hours: 2, resource: 'Studio B', resourceId: studioB, typeName: 'Recording Studio', baseRate: 1000, weekendRate: 1500, setup: ['Voice-over', 1000], customer: 'Imran Qureshi', status: 'completed', source: 'walk_in' },
        { day: -5, start: 15, hours: 4, resource: 'Mixing Suite', resourceId: mixSuite, typeName: 'Mixing & Mastering Suite', baseRate: 1500, weekendRate: 1500, customer: 'Devansh Rao', status: 'completed', source: 'staff', notes: 'Final mix for EP, 5 tracks.' },
        { day: -3, start: 16, hours: 2, resource: 'Studio B', resourceId: studioB, typeName: 'Recording Studio', baseRate: 1000, weekendRate: 1500, customer: 'Tara Fernandes', status: 'completed', source: 'online' },
        { day: -2, start: 12, hours: 2, resource: 'Podcast Room 1', resourceId: pod1, typeName: 'Podcast Room', baseRate: 800, weekendRate: 1000, setup: ['Audio Podcast', 800], customer: 'Ananya Bose', status: 'cancelled', source: 'online', notes: 'Customer cancelled — exam clash.' },
        { day: -1, start: 19, hours: 2, resource: 'Studio A', resourceId: studioA, typeName: 'Recording Studio', baseRate: 1200, weekendRate: 1500, setup: ['Vocal Recording', 1500], customer: 'Imran Qureshi', status: 'no_show', source: 'staff' },
        { day: 1, start: 13, hours: 3, resource: 'Studio A', resourceId: studioA, typeName: 'Recording Studio', baseRate: 1200, weekendRate: 1500, setup: ['Band Session', 2500], customer: 'Rohan Desai', status: 'confirmed', source: 'staff', notes: 'Bringing drummer + bassist.' },
        { day: 2, start: 17, hours: 2, resource: 'Podcast Room 1', resourceId: pod1, typeName: 'Podcast Room', baseRate: 800, weekendRate: 1000, setup: ['Video Podcast', 1400], customer: 'Sneha Kulkarni', status: 'confirmed', source: 'online' },
        { day: 4, start: 10, hours: 3, resource: 'Studio B', resourceId: studioB, typeName: 'Recording Studio', baseRate: 1000, weekendRate: 1500, setup: ['Advertisement', 1800], customer: 'Tara Fernandes', status: 'confirmed', source: 'staff' },
      ]
      const seq: Record<string, number> = {}
      for (const b of plan) {
        const d = istDate(b.day)
        const weekend = d.dow === 0 || d.dow === 6
        // Same precedence the app uses: setup rate, else (weekend rate on weekends) type/override rate.
        const rate = b.setup ? b.setup[1] : weekend && b.weekendRate ? b.weekendRate : b.baseRate
        const subtotal = rate * b.hours
        const tax = Math.round(subtotal * GST) / 100
        const startsAt = `${d.iso}T${hh(b.start)}:00:00+05:30`
        const endsAt = `${d.iso}T${hh(b.start + b.hours)}:00:00+05:30`
        seq[d.compact] = (seq[d.compact] ?? 0) + 1
        const number = `BK-${d.compact}-${String(seq[d.compact]).padStart(3, '0')}`
        const c = customers.find((x) => x.name === b.customer)!

        const row = await db.query<{ id: string }>(
          `insert into public.bookings
             (tenant_id, branch_id, booking_number, customer_id, customer_name, customer_phone, customer_email,
              status, source, subtotal, tax, total, notes, created_by, created_at, updated_at,
              checked_in_at, completed_at, cancelled_at, cancellation_reason)
           values ($1,$2,$3,$4,$5,$6,$7,$8::booking_status,$9::booking_source,$10,$11,$12,$13,$14,
                   $15::timestamptz - interval '2 days', $15::timestamptz - interval '2 days',
                   $16, $17, $18, $19)
           returning id`,
          [
            tenantId, branchId, number, custId[b.customer], c.name, c.phone, c.email,
            b.status, b.source, subtotal.toFixed(2), tax.toFixed(2), (subtotal + tax).toFixed(2), b.notes ?? null, ownerId,
            startsAt,
            b.status === 'completed' ? startsAt : null,
            b.status === 'completed' ? endsAt : null,
            b.status === 'cancelled' ? startsAt : null,
            b.status === 'cancelled' ? 'Customer cancelled' : null,
          ],
        )
        await db.query(
          `insert into public.booking_slots
             (tenant_id, booking_id, resource_id, starts_at, ends_at, rate_applied, slot_total, tax_rate_percent,
              pricing_mode, setup_id, setup_name, rate_unit, resource_name, resource_type_name, active)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'per_resource',$9,$10,'hour',$11,$12,$13)`,
          [
            tenantId, row.rows[0].id, b.resourceId, startsAt, endsAt, rate.toFixed(2), subtotal.toFixed(2), GST,
            b.setup ? setups[`${b.resourceId}:${b.setup[0]}`] : null, b.setup ? b.setup[0] : null,
            b.resource, b.typeName,
            // A cancelled booking releases its slot (active=false) so the room is free again.
            b.status !== 'cancelled',
          ],
        )
      }
      console.log(`✓ ${plan.length} bookings`)
    } else {
      console.log('• bookings already present — skipped')
    }

    // 12. Expense categories + Enterprise subscription
    await db.query(
      `insert into public.expense_categories (tenant_id, name)
       select $1, unnest($2::text[]) on conflict do nothing`,
      [tenantId, DEFAULT_EXPENSE_CATEGORIES as unknown as string[]],
    )
    const sub = await db.query(
      `insert into public.tenant_subscriptions
         (tenant_id, plan_id, billing_period, status, current_period_start, current_period_end)
       select $1, p.id, 'monthly', 'active', now(), now() + interval '1 month'
         from public.plans p
        where lower(btrim(p.name)) = 'enterprise'
          and not exists (
            select 1 from public.tenant_subscriptions s
             where s.tenant_id = $1 and s.status in ('trialing','active','past_due'))`,
      [tenantId],
    )
    console.log(`✓ expense categories; subscription ${sub.rowCount ? 'added (Enterprise)' : 'already present'}`)

    await db.query('commit')
  } catch (e) {
    await db.query('rollback')
    throw e
  } finally {
    await db.end()
  }

  console.log('\nDone. Log in at http://harmony-studio.lvh.me:3000/login')
  console.log('  Owner         owner@harmony.test      / demo1234')
  console.log('  Manager       manager@harmony.test    / demo1234')
  console.log('  Receptionist  reception@harmony.test  / demo1234')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
