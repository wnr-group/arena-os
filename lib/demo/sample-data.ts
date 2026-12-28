import type { TenantIndustry } from '@/lib/industries/config'

/**
 * Sample data for a demo workspace — the ONE seeding path.
 *
 * `scripts/seed-demo.ts` (the local developer seed) and the workspace-creation
 * transaction (lib/onboarding/service.ts) both call seedSampleData() below, so
 * there is exactly one description of what a fresh venue looks like, per industry.
 * The gaming-cafe pack is the data seed-demo.ts always inserted, moved here
 * unchanged; the other industries only add their own packs.
 *
 * ── Isolation ───────────────────────────────────────────────────────────────
 * Every row is written with the tenant's id, inside that tenant, and nothing here
 * touches a subscription, invoice, payment or the platform catalogue — a demo
 * workspace's sample data can never reach another tenant's records or billing.
 * Customer phones/emails are non-routable placeholders.
 *
 * ── Idempotent ──────────────────────────────────────────────────────────────
 * Every insert is `on conflict`, so re-running (seed-demo, a retried transaction)
 * updates in place instead of stacking duplicates.
 *
 * Takes a tiny `run(sql, params)` function rather than a driver, so it works with
 * the plain `pg` client the seed script uses and with a drizzle transaction.
 * This file is import-safe from scripts: no `server-only`, no app aliases beyond types.
 */

export type SqlRunner = (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, string>> }>

export type SampleResourceType = {
  name: string
  hourlyRate: string
  bufferMinutes: number
  capacity: number | null
  color: string
}

export type SampleCustomer = {
  phone: string
  name: string
  email: string | null
  tags: string[]
  membershipStatus: string | null
  notes: string[]
}

export type SamplePack = {
  resourceTypes: SampleResourceType[]
  /** `type` names a resourceTypes entry. */
  resources: Array<{ name: string; type: string }>
  hours: { open: string; close: string }
  customers: SampleCustomer[]
  menu?: Array<{ category: string; items: Array<{ name: string; price: string; description?: string }> }>
}

/** Used by every industry that has no customer story of its own. */
const GENERIC_CUSTOMERS: SampleCustomer[] = [
  { phone: '+919876543210', name: 'Asha Iyer', email: 'asha@example.test', tags: ['VIP', 'Regular'], membershipStatus: 'gold', notes: ['Books most Friday evenings.'] },
  { phone: '+919812345678', name: 'Rohit Menon', email: 'rohit@example.test', tags: ['Regular'], membershipStatus: null, notes: ['Usually comes with a group of four.'] },
  { phone: '+919900112233', name: 'Fatima Sheikh', email: null, tags: ['Weekday'], membershipStatus: null, notes: [] },
  { phone: '+919845001122', name: 'Vikram Nair', email: 'vikram@example.test', tags: [], membershipStatus: 'silver', notes: ['Paid a ₹500 advance last visit — adjust on the next bill.'] },
  { phone: '+919701234567', name: 'Meera Krishnan', email: 'meera@example.test', tags: ['Birthday party'], membershipStatus: null, notes: [] },
]

const SNACKS: NonNullable<SamplePack['menu']> = [
  {
    category: 'Snacks',
    items: [
      { name: 'Masala Fries', price: '120.00' },
      { name: 'Veg Sandwich', price: '110.00' },
      { name: 'Nachos & Cheese', price: '150.00' },
    ],
  },
  {
    category: 'Drinks',
    items: [
      { name: 'Cold Coffee', price: '90.00' },
      { name: 'Fresh Lime Soda', price: '60.00' },
      { name: 'Bottled Water', price: '20.00' },
    ],
  },
]

const STUDIO_HOURS = { open: '09:00', close: '22:00' }

export const INDUSTRY_SAMPLE: Record<TenantIndustry, SamplePack> = {
  gaming_cafe: {
    resourceTypes: [
      { name: 'PS5 Station', hourlyRate: '150.00', bufferMinutes: 0, capacity: 4, color: '#6366f1' },
      { name: 'Snooker Table', hourlyRate: '250.00', bufferMinutes: 10, capacity: 4, color: '#10b981' },
    ],
    resources: [
      { name: 'PS5 #1', type: 'PS5 Station' },
      { name: 'PS5 #2', type: 'PS5 Station' },
      { name: 'PS5 #3', type: 'PS5 Station' },
      { name: 'Snooker #1', type: 'Snooker Table' },
      { name: 'Snooker #2', type: 'Snooker Table' },
    ],
    hours: { open: '10:00', close: '23:00' },
    customers: [
      { phone: '+919876543210', name: 'Asha Iyer', email: 'asha@example.test', tags: ['VIP', 'Regular'], membershipStatus: 'gold', notes: ['Prefers PS5 #1 by the window. Books most Friday evenings.', 'Allergic to peanuts — keep the snack platter away from her table.'] },
      { phone: '+919812345678', name: 'Rohit Menon', email: 'rohit@example.test', tags: ['Regular'], membershipStatus: null, notes: ['Usually brings a group of four for snooker.'] },
      { phone: '+919900112233', name: 'Fatima Sheikh', email: null, tags: ['Student', 'Weekday'], membershipStatus: null, notes: [] },
      { phone: '+919845001122', name: 'Vikram Nair', email: 'vikram@example.test', tags: [], membershipStatus: 'silver', notes: ['Paid a ₹500 advance in cash on his last visit — adjust on the next bill.'] },
      { phone: '+919701234567', name: 'Meera Krishnan', email: 'meera@example.test', tags: ['Birthday party'], membershipStatus: null, notes: [] },
    ],
    menu: SNACKS,
  },
  restaurant: {
    resourceTypes: [
      { name: 'Dining Table', hourlyRate: '0.00', bufferMinutes: 0, capacity: 4, color: '#f59e0b' },
      { name: 'Family Table', hourlyRate: '0.00', bufferMinutes: 0, capacity: 8, color: '#ef4444' },
    ],
    resources: [
      { name: 'Table 1', type: 'Dining Table' },
      { name: 'Table 2', type: 'Dining Table' },
      { name: 'Table 3', type: 'Dining Table' },
      { name: 'Table 4', type: 'Dining Table' },
      { name: 'Table 5', type: 'Family Table' },
      { name: 'Table 6', type: 'Family Table' },
    ],
    hours: { open: '11:00', close: '23:00' },
    customers: GENERIC_CUSTOMERS,
    menu: [
      {
        category: 'Starters',
        items: [
          { name: 'Paneer Tikka', price: '240.00', description: 'Charred cottage cheese, mint chutney' },
          { name: 'Chicken 65', price: '260.00' },
          { name: 'Veg Spring Rolls', price: '180.00' },
        ],
      },
      {
        category: 'Mains',
        items: [
          { name: 'Butter Chicken', price: '340.00' },
          { name: 'Dal Makhani', price: '260.00' },
          { name: 'Veg Biryani', price: '280.00' },
          { name: 'Garlic Naan', price: '60.00' },
        ],
      },
      {
        category: 'Drinks & Desserts',
        items: [
          { name: 'Masala Chai', price: '50.00' },
          { name: 'Sweet Lassi', price: '90.00' },
          { name: 'Gulab Jamun', price: '110.00' },
        ],
      },
    ],
  },
  recording_studio: {
    resourceTypes: [
      { name: 'Recording Room', hourlyRate: '900.00', bufferMinutes: 15, capacity: 6, color: '#8b5cf6' },
      { name: 'Vocal Booth', hourlyRate: '500.00', bufferMinutes: 10, capacity: 2, color: '#ec4899' },
    ],
    resources: [
      { name: 'Studio A', type: 'Recording Room' },
      { name: 'Studio B', type: 'Recording Room' },
      { name: 'Vocal Booth 1', type: 'Vocal Booth' },
    ],
    hours: STUDIO_HOURS,
    customers: GENERIC_CUSTOMERS,
  },
  podcast_studio: {
    resourceTypes: [
      { name: 'Podcast Room', hourlyRate: '1200.00', bufferMinutes: 15, capacity: 4, color: '#0ea5e9' },
      { name: 'Video Set', hourlyRate: '1800.00', bufferMinutes: 15, capacity: 6, color: '#14b8a6' },
    ],
    resources: [
      { name: 'Podcast Room 1', type: 'Podcast Room' },
      { name: 'Podcast Room 2', type: 'Podcast Room' },
      { name: 'Video Set A', type: 'Video Set' },
    ],
    hours: STUDIO_HOURS,
    customers: GENERIC_CUSTOMERS,
  },
  dance_studio: {
    resourceTypes: [
      { name: 'Dance Hall', hourlyRate: '700.00', bufferMinutes: 10, capacity: 25, color: '#f43f5e' },
      { name: 'Practice Room', hourlyRate: '350.00', bufferMinutes: 5, capacity: 8, color: '#a855f7' },
    ],
    resources: [
      { name: 'Main Hall', type: 'Dance Hall' },
      { name: 'Hall 2', type: 'Dance Hall' },
      { name: 'Practice Room 1', type: 'Practice Room' },
      { name: 'Practice Room 2', type: 'Practice Room' },
    ],
    hours: { open: '07:00', close: '22:00' },
    customers: GENERIC_CUSTOMERS,
  },
  vr_centre: {
    resourceTypes: [
      { name: 'VR Pod', hourlyRate: '400.00', bufferMinutes: 5, capacity: 2, color: '#06b6d4' },
      { name: 'Free-roam Arena', hourlyRate: '1500.00', bufferMinutes: 10, capacity: 6, color: '#84cc16' },
    ],
    resources: [
      { name: 'VR Pod 1', type: 'VR Pod' },
      { name: 'VR Pod 2', type: 'VR Pod' },
      { name: 'VR Pod 3', type: 'VR Pod' },
      { name: 'Arena', type: 'Free-roam Arena' },
    ],
    hours: { open: '11:00', close: '22:00' },
    customers: GENERIC_CUSTOMERS,
    menu: SNACKS,
  },
  other: {
    resourceTypes: [{ name: 'Room', hourlyRate: '500.00', bufferMinutes: 10, capacity: 6, color: '#64748b' }],
    resources: [
      { name: 'Room 1', type: 'Room' },
      { name: 'Room 2', type: 'Room' },
    ],
    hours: { open: '10:00', close: '20:00' },
    customers: GENERIC_CUSTOMERS,
  },
}

export type SeedSampleInput = {
  tenantId: string
  branchId: string
  industry: TenantIndustry
  /** Attributed as the author of the sample customer notes. */
  createdByMembershipId: string
}

/** Write the industry's sample resources, hours, customers (with notes) and menu. Safe to re-run. */
export async function seedSampleData(run: SqlRunner, input: SeedSampleInput): Promise<void> {
  const { tenantId, branchId } = input
  const pack = INDUSTRY_SAMPLE[input.industry] ?? INDUSTRY_SAMPLE.other

  const typeIds = new Map<string, string>()
  for (const t of pack.resourceTypes) {
    const r = await run(
      `insert into public.resource_types (tenant_id, name, hourly_rate, buffer_minutes, capacity, color)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (tenant_id, name) do update set hourly_rate = excluded.hourly_rate
       returning id`,
      [tenantId, t.name, t.hourlyRate, t.bufferMinutes, t.capacity, t.color],
    )
    typeIds.set(t.name, r.rows[0].id)
  }

  for (const [i, r] of pack.resources.entries()) {
    await run(
      `insert into public.resources (tenant_id, branch_id, resource_type_id, name, sort_order)
       values ($1,$2,$3,$4,$5)
       on conflict (tenant_id, name) do nothing`,
      [tenantId, branchId, typeIds.get(r.type), r.name, i + 1],
    )
  }

  for (let dow = 0; dow < 7; dow++) {
    await run(
      `insert into public.working_hours (tenant_id, branch_id, day_of_week, open_time, close_time, is_closed)
       values ($1,$2,$3,$4,$5,false)
       on conflict (branch_id, day_of_week) do update set open_time = excluded.open_time, close_time = excluded.close_time`,
      [tenantId, branchId, dow, pack.hours.open, pack.hours.close],
    )
  }

  for (const c of pack.customers) {
    const row = await run(
      `insert into public.customers (tenant_id, phone, name, email, tags, membership_status)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (tenant_id, phone)
       do update set name = excluded.name, email = excluded.email,
                     tags = excluded.tags, membership_status = excluded.membership_status
       returning id`,
      [tenantId, c.phone, c.name, c.email, c.tags, c.membershipStatus],
    )
    const customerId = row.rows[0].id
    // Notes have no natural key: clear this customer's notes before re-inserting so a re-run does not stack duplicates.
    await run('delete from public.customer_notes where customer_id = $1', [customerId])
    for (const body of c.notes) {
      await run(
        `insert into public.customer_notes (tenant_id, customer_id, body, created_by)
         values ($1,$2,$3,$4)`,
        [tenantId, customerId, body, input.createdByMembershipId],
      )
    }
  }

  for (const [ci, cat] of (pack.menu ?? []).entries()) {
    const c = await run(
      `insert into public.menu_categories (tenant_id, name, sort_order)
       values ($1,$2,$3)
       on conflict (tenant_id, name) do update set sort_order = excluded.sort_order
       returning id`,
      [tenantId, cat.category, ci],
    )
    for (const [ii, item] of cat.items.entries()) {
      // menu_items has no unique key on name; guard with not-exists so a re-run is a no-op.
      await run(
        `insert into public.menu_items (tenant_id, category_id, name, price, description, sort_order)
         select $1, $2, $3, $4, $5, $6
          where not exists (
            select 1 from public.menu_items where tenant_id = $1 and category_id = $2 and name = $3
          )`,
        [tenantId, c.rows[0].id, item.name, item.price, item.description ?? null, ii],
      )
    }
  }
}
