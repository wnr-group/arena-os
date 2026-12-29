/**
 * Drizzle schema — the TypeScript source of truth for typed queries.
 *
 * The DATABASE structure (including RLS policies, helper functions, roles and
 * grants that Drizzle cannot express) is authored as SQL in db/migrations. Keep
 * the table/column shapes here in sync with those migrations.
 */
import { relations, sql } from 'drizzle-orm'
import {
  pgTable,
  pgView,
  pgEnum,
  uuid,
  text,
  boolean,
  timestamp,
  date,
  time,
  numeric,
  integer,
  smallint,
  jsonb,
  unique,
  uniqueIndex,
  index,
  primaryKey,
  foreignKey,
  customType,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

// ── enums ────────────────────────────────────────────────────────────────────
export const onlinePaymentMode = pgEnum('online_payment_mode', ['optional_full', 'venue', 'advance', 'full'])
export const advanceType = pgEnum('advance_type', ['fixed', 'percent'])
export const tenantStatus = pgEnum('tenant_status', ['trial', 'active', 'suspended', 'cancelled'])
export const tenantIndustry = pgEnum('tenant_industry', [
  'gaming_cafe',
  'recording_studio',
  'podcast_studio',
  'dance_studio',
  'vr_centre',
  'restaurant',
  'other',
])
export const branchStatus = pgEnum('branch_status', ['active', 'inactive'])
export const memberRole = pgEnum('member_role', [
  'owner',
  'manager',
  'cashier',
  'kitchen_staff',
  'floor_staff',
  'receptionist',
])
export const memberStatus = pgEnum('member_status', ['invited', 'active', 'disabled'])

// ── identity (global, not tenant-scoped) ─────────────────────────────────────
// users + sessions are owned/read only through the OWNER connection (auth is a
// privileged bootstrap). They are NOT granted to the app role, so a tenant query
// can never enumerate the global user table.
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name'),
  /** 0198: optional mobile, E.164 (+919876543210). Set by account-only signup. */
  phone: text('phone'),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(), // opaque random token stored in the cookie
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── tenancy (RLS-protected, granted to app role) ─────────────────────────────
export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  industry: tenantIndustry('industry').notNull().default('gaming_cafe'),
  status: tenantStatus('status').notNull().default('trial'),
  currency: text('currency').notNull().default('INR'),
  timezone: text('timezone').notNull().default('Asia/Kolkata'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const branches = pgTable(
  'branches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    address: text('address'),
    /** 0190: shown in booking SMS ("Venue, City"). Optional; no backfill. */
    city: text('city'),
    phone: text('phone'),
    timezone: text('timezone'),
    isPrimary: boolean('is_primary').notNull().default(false),
    status: branchStatus('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('branches_tenant_name_key').on(t.tenantId, t.name),
    index('idx_branches_tenant').on(t.tenantId),
  ],
)

export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    role: memberRole('role').notNull().default('cashier'),
    status: memberStatus('status').notNull().default('active'),
    fullName: text('full_name'),
    email: text('email'),
    phone: text('phone'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('memberships_tenant_user_key').on(t.tenantId, t.userId),
    index('idx_memberships_user').on(t.userId),
    index('idx_memberships_tenant').on(t.tenantId),
  ],
)

// ── booking module (migration 0003) ─────────────────────────────────────────
export const resourceStatus = pgEnum('resource_status', ['available', 'maintenance', 'inactive'])
export const bookingStatus = pgEnum('booking_status', [
  'pending_payment',
  'confirmed',
  'checked_in',
  'completed',
  'cancelled',
  'no_show',
])
export const bookingSource = pgEnum('booking_source', ['walk_in', 'staff', 'online'])

export const resourceTypes = pgTable(
  'resource_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    // M21 per-head #1 (0094): what hourlyRate MEANS depends on pricingMode —
    // 'per_resource' (default, every pre-existing type): rate per resource
    // per hour, unchanged. 'per_head': rate per player per hour — the same
    // column, billed by headCount instead of by resource.
    hourlyRate: numeric('hourly_rate', { precision: 10, scale: 2 }).notNull().default('0'),
    bufferMinutes: integer('buffer_minutes').notNull().default(0),
    capacity: integer('capacity'),
    color: text('color'),
    imageUrl: text('image_url'),
    // Migration 0092 — mirrors menuItems.taxRateId's FK shape (nullable, SET
    // NULL on delete). Only a rate with appliesTo 'resources' or 'both' may be
    // assigned here; enforced in lib/actions/resources.ts, not by the FK.
    taxRateId: uuid('tax_rate_id').references((): AnyPgColumn => taxRates.id, { onDelete: 'set null' }),
    // M21 per-head #1 (0094): 'per_resource' | 'per_head'. See hourlyRate.
    pricingMode: text('pricing_mode').notNull().default('per_resource'),
    // M21 per-head #1 (0094): floor on headCount for a per_head booking on
    // this type (e.g. snooker = 2). Unused (default 1) for per_resource types.
    minPlayers: smallint('min_players').notNull().default(1),
    // M22 #1 (0095): weekend hourly rate. Null = no weekend pricing
    // configured — weekend prices the same as weekday. hourlyRate (and
    // resources.hourlyRateOverride) remains the weekday rate.
    weekendRate: numeric('weekend_rate', { precision: 10, scale: 2 }),
    // M29 #1 (0105): board pricing — the base rate covers includedPlayers
    // players, plus extraPlayerRate per extra player per hour (null = off;
    // extraPlayerWeekendRate null falls back to extraPlayerRate). per_resource
    // types on gaming_cafe tenants only; enforced in the write path.
    includedPlayers: smallint('included_players').notNull().default(1),
    extraPlayerRate: numeric('extra_player_rate', { precision: 10, scale: 2 }),
    extraPlayerWeekendRate: numeric('extra_player_weekend_rate', { precision: 10, scale: 2 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('resource_types_tenant_name_key').on(t.tenantId, t.name),
    index('idx_resource_types_tenant').on(t.tenantId),
  ],
)

export const resources = pgTable(
  'resources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    resourceTypeId: uuid('resource_type_id')
      .notNull()
      .references(() => resourceTypes.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    hourlyRateOverride: numeric('hourly_rate_override', { precision: 10, scale: 2 }),
    status: resourceStatus('status').notNull().default('available'),
    imageUrl: text('image_url'),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    // 0173: party sizes a table takes; NULL = no limit on that side.
    minSeats: integer('min_seats'),
    maxSeats: integer('max_seats'),
    // M20 (0152): the floor section this table sits in, and a server assigned to
    // the table itself (overrides the section's).
    sectionId: uuid('section_id').references((): AnyPgColumn => floorSections.id, { onDelete: 'set null' }),
    assignedServerId: uuid('assigned_server_id').references(() => memberships.id, { onDelete: 'set null' }),
    // Unguessable public identifier for the QR-at-station ordering entry
    // point — see 0048_resource_qr_token.sql for why this can't just be id.
    qrToken: uuid('qr_token').notNull().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('resources_tenant_name_key').on(t.tenantId, t.name),
    unique('resources_tenant_qr_key').on(t.tenantId, t.qrToken),
    index('idx_resources_branch').on(t.tenantId, t.branchId),
    index('idx_resources_type').on(t.resourceTypeId),
  ],
)

// M24 #1 (0099): a per-SET named priced configuration (Kitchen, Royal, …),
// child of the physical resource. Optional — a resource with no setups keeps
// its base resourceTypes.hourlyRate. A booking still reserves the physical
// resourceId, so bookingSlots' existing GiST exclusion (0003) blocks every
// other setup on the same set for free — no new locking needed.
export const resourceSetups = pgTable(
  'resource_setups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    rate: numeric('rate', { precision: 10, scale: 2 }).notNull(),
    // 'hour' (default) or 'day' — day is the new M24 pricing axis: date-range
    // x day rate, rather than duration x hourly rate.
    rateUnit: text('rate_unit').notNull().default('hour'),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('resource_setups_resource_name_key').on(t.resourceId, t.name),
    index('idx_resource_setups_tenant').on(t.tenantId),
    index('idx_resource_setups_resource').on(t.resourceId),
  ],
)

// M35 #7 (0113): up to 3 photos per setup. The cap is enforced by the database
// — position CHECK (1..3, in the migration; Drizzle doesn't model CHECKs here)
// plus the (setup_id, position) unique below. position 1 is the card cover.
export const resourceSetupImages = pgTable(
  'resource_setup_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    setupId: uuid('setup_id')
      .notNull()
      .references(() => resourceSetups.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    position: smallint('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('resource_setup_images_setup_position_key').on(t.setupId, t.position),
    index('idx_resource_setup_images_tenant').on(t.tenantId),
  ],
)

// M27 #1 (0102): a resource type's fixed hourly rate on one literal calendar
// date, overriding both weekendRate and the weekday base hourlyRate. Not
// industry-gated, same as weekendRate — a sibling pricing axis on
// resourceTypes. A one-off date, not a recurring rule (v1 boundary).
export const holidayRates = pgTable(
  'holiday_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    resourceTypeId: uuid('resource_type_id')
      .notNull()
      .references(() => resourceTypes.id, { onDelete: 'cascade' }),
    // Plain calendar date, no time/timezone component — compared against the
    // tenant's own local wall-clock date at slot-start time (todayInZone),
    // same concept business_profiles.weekendDays uses. Not a timestamptz.
    date: date('date').notNull(),
    // Fixed/undiscountable — an active happy-hour rule does NOT apply on top
    // of this, unlike weekendRate.
    rate: numeric('rate', { precision: 10, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Matches the actual DB constraint name — the migration's inline
    // `unique (resource_type_id, date)` let Postgres auto-name it
    // holiday_rates_resource_type_id_date_key, not a Drizzle-chosen one.
    unique('holiday_rates_resource_type_id_date_key').on(t.resourceTypeId, t.date),
    index('idx_holiday_rates_tenant').on(t.tenantId),
    index('idx_holiday_rates_type').on(t.resourceTypeId),
  ],
)

export const workingHours = pgTable(
  'working_hours',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    dayOfWeek: smallint('day_of_week').notNull(),
    openTime: text('open_time').notNull().default('10:00'),
    closeTime: text('close_time').notNull().default('22:00'),
    isClosed: boolean('is_closed').notNull().default(false),
    /** Open a full 24 hours (00:00 → next midnight), ignoring open/close times
     *  (migration 0098). Never combined with is_closed. */
    open24h: boolean('open_24h').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('working_hours_branch_day_key').on(t.branchId, t.dayOfWeek),
    index('idx_working_hours_branch').on(t.tenantId, t.branchId),
  ],
)

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    bookingNumber: text('booking_number').notNull(),
    // Unguessable public identifier — see 0026_booking_confirmation_token.sql
    // for why this can't just be bookingNumber.
    confirmationToken: uuid('confirmation_token').notNull().defaultRandom(),
    // Snapshot of what the guest gave at the time (migration 0003) …
    customerName: text('customer_name'),
    customerPhone: text('customer_phone'),
    customerEmail: text('customer_email'),
    // … and the directory entry it belongs to (migration 0007). Nullable: a
    // booking taken without a phone, or one whose customer was later removed.
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    status: bookingStatus('status').notNull().default('confirmed'),
    /** M36 #3 (0115): when an unpaid pending_payment hold lapses. */
    paymentHoldExpiresAt: timestamp('payment_hold_expires_at', { withTimezone: true }),
    source: bookingSource('source').notNull().default('staff'),
    subtotal: numeric('subtotal', { precision: 10, scale: 2 }).notNull().default('0'),
    discount: numeric('discount', { precision: 10, scale: 2 }).notNull().default('0'),
    tax: numeric('tax', { precision: 10, scale: 2 }).notNull().default('0'),
    total: numeric('total', { precision: 10, scale: 2 }).notNull().default('0'),
    deposit: numeric('deposit', { precision: 10, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    /** Why it was cancelled (migration 0097). Null until a cancellation happens;
     *  never cleared afterward, even if the booking is later reused. */
    cancellationReason: text('cancellation_reason'),
    /**
     * Raised (migration 0047) when a CUSTOMER cancels a booking the venue is
     * holding a deposit against. Nothing is refunded automatically — this is
     * the staff work queue, and only staff ever lower it.
     */
    depositReviewRequired: boolean('deposit_review_required').notNull().default(false),
    // M17 (0071): an open-ended table session's guest count and its direct
    // resource link (in place of booking_slots — see that migration's
    // comment). Null for every timed booking in every other industry.
    coverCount: integer('cover_count'),
    // M20 (0150): set only for a table reservation — the start time it was
    // made for and its length. Kept after the party is seated.
    reservedFor: timestamp('reserved_for', { withTimezone: true }),
    reservedMinutes: integer('reserved_minutes'),
    // M20 (0152): the server who worked this table session, stamped at seating.
    serverId: uuid('server_id').references(() => memberships.id, { onDelete: 'set null' }),
    resourceId: uuid('resource_id').references(() => resources.id, { onDelete: 'restrict' }),
    // M17 (0072): when the table's bill was requested. Null for every
    // non-restaurant booking.
    billRequestedAt: timestamp('bill_requested_at', { withTimezone: true }),
    // M21 (0093): how this booking was taken — 'reserved' (default, every
    // pre-existing and future non-walk-in booking) or 'walkin'. Gated at the
    // action layer per industry, not just the UI.
    channel: text('channel').notNull().default('reserved'),
    // M21 (0093): walk-in billing shape — 'open_tab' | 'timed' | null. Null
    // for every reserved booking.
    billingMode: text('billing_mode'),
    // M21 (0093): a timed walk-in's current committed end; moves forward on
    // extension. Null for open-tab and every reserved booking.
    committedEndAt: timestamp('committed_end_at', { withTimezone: true }),
    // M21 (0093): minutes before committedEndAt the heads-up alarm fires for
    // a timed walk-in. Default 5.
    warningMinutes: smallint('warning_minutes').notNull().default(5),
    // M21 per-head #1 (0094): player count for a per_head booking. Null for
    // every per_resource booking.
    headCount: smallint('head_count'),
    // 0181: staff reopened this walk-in tab, so the auto-close sweep leaves it alone.
    autoCloseExempt: boolean('auto_close_exempt').notNull().default(false),
    // SUPERSEDED by advance_payments (M30 #1, 0107) — advancePaid/advanceApplied
    // are retained but no longer read; sum the ledger instead.
    // M26 #1 (0101): cash collected from the customer before this
    // booking/walk-in existed, recorded by staff. Distinct from `deposit`
    // (money still owed via the online Razorpay "Pay Deposit" flow). 0 for
    // every booking with nothing collected upfront.
    advancePaid: numeric('advance_paid', { precision: 10, scale: 2 }).notNull().default('0'),
    // M26 #1 (0101): idempotency flag — true once advancePaid has been
    // folded into a real payments row against an issued invoice, so the
    // same cash can never be applied twice.
    advanceApplied: boolean('advance_applied').notNull().default(false),
    // M28 #1 (0104): true when an owner/manager entered this booking after the
    // session already happened (backdated entry). Explicit flag, never inferred
    // from timestamps. False for every booking created any other way.
    backdated: boolean('backdated').notNull().default(false),
    // 0173: client-supplied key that makes a double-submitted public reservation
    // resolve to the first booking. Unique per tenant (partial index in the DB).
    idempotencyKey: text('idempotency_key'),
  },
  (t) => [
    unique('bookings_tenant_number_key').on(t.tenantId, t.bookingNumber),
    unique('bookings_tenant_token_key').on(t.tenantId, t.confirmationToken),
    // Target of the composite (tenant_id, booking_id) FK on invoices (0010).
    unique('bookings_tenant_id_key').on(t.tenantId, t.id),
    index('idx_bookings_branch').on(t.tenantId, t.branchId),
    index('idx_bookings_status').on(t.tenantId, t.status),
    index('idx_bookings_customer').on(t.tenantId, t.customerId),
    // Partial (resource_id is not null) in the DB — see 0071_table_sessions.sql.
    index('idx_bookings_resource').on(t.tenantId, t.resourceId),
    // Partial (committed_end_at is not null) in the DB — M21 sessions board.
    index('idx_bookings_committed_end').on(t.tenantId, t.committedEndAt),
  ],
)

export const bookingSlots = pgTable(
  'booking_slots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /**
     * Null when this row is an EVENT RESOURCE BLOCK (M15 #4, migration 0130).
     * `booking_slots_one_owner` CHECKs that exactly one of bookingId/eventId is
     * set, so a slot always has exactly one lifecycle that releases it.
     */
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    /**
     * Set when this row reserves a resource for an EVENT rather than a
     * customer (0130). The booking_slots_no_overlap exclusion constraint treats
     * both identically — which is the whole mechanism by which an event and a
     * booking cannot occupy one resource at the same time.
     */
    eventId: uuid('event_id'),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'restrict' }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    // M21 (0093): null for an open-tab walk-in until checkout finalizes it.
    // Always set for every reserved/timed booking.
    endsAt: timestamp('ends_at', { withTimezone: true }),
    rateApplied: numeric('rate_applied', { precision: 10, scale: 2 }).notNull().default('0'),
    slotTotal: numeric('slot_total', { precision: 10, scale: 2 }).notNull().default('0'),
    // Migration 0092 — snapshot of the resource type's tax rate at booking
    // time, same discipline as rateApplied/resourceName/resourceTypeName
    // above and orderItems.taxRate for food: never re-derived from live
    // config on read, so a rate change tomorrow can't reprice a booking taken
    // today. 0 (the default) means "no resources tax configured," identical
    // to the pre-0092 hardcoded behaviour in loadBookingLines.
    taxRatePercent: numeric('tax_rate_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    // M21 per-head #1 (0094): snapshot of the booking's headCount and the
    // resource type's pricingMode at booking time — same discipline as
    // rateApplied/taxRatePercent above. Null/null for a per_resource booking.
    headCount: smallint('head_count'),
    pricingMode: text('pricing_mode'),
    // M23 #1: true when at least one segment of this slot's window actually
    // billed at a happy-hour-discounted rate — set at booking time, never
    // recomputed. loadBookingLines (lib/billing/invoice.ts) reads this to
    // decide how to bill the slot: a flat hours × rate_applied reconstruction
    // cannot reproduce a per-segment blend, so a flagged slot bills as its
    // already-computed slot_total instead, same shape a walk-in's happy-hour
    // blend already uses.
    happyHourApplied: boolean('happy_hour_applied').notNull().default(false),
    // M24 #1 (0099): the resource_setups row selected for this booking, if
    // any — snapshot discipline, same as resourceName/resourceTypeName.
    // Null for every base-rate (no-setup) booking. ON DELETE SET NULL:
    // deleting a setup definition must not delete booking history.
    setupId: uuid('setup_id').references(() => resourceSetups.id, { onDelete: 'set null' }),
    setupName: text('setup_name'),
    // 'hour' (default, every pre-existing row) or 'day' — frozen at booking
    // time so a later edit to the setup can't reprice a booking already
    // taken.
    rateUnit: text('rate_unit').notNull().default('hour'),
    // M27 #1 (0102): true when this slot's rateApplied came from a
    // holiday_rates row at booking time — snapshot discipline, same as
    // happyHourApplied above. Reporting signal only: rateApplied already
    // captures the actual charge regardless. False for every pre-existing
    // row and every slot with no holiday rate configured for its resource
    // type/date.
    holidayRateApplied: boolean('holiday_rate_applied').notNull().default(false),
    // M29 #1 (0105): per-extra-player rate charged for this slot, frozen at
    // booking time. Null unless a board-with-surcharge booking (headCount
    // then holds the player count).
    extraPlayerRateApplied: numeric('extra_player_rate_applied', { precision: 10, scale: 2 }),
    // M29 #8 (0106): included players frozen at walk-in start so a mid-session
    // resource_types edit can't re-price the surcharge. Null = no snapshot
    // (legacy / non-board / reserved) -> checkout falls back to the live value.
    includedPlayersApplied: smallint('included_players_applied'),
    resourceName: text('resource_name').notNull(),
    resourceTypeName: text('resource_type_name').notNull(),
    active: boolean('active').notNull().default(true),
    // 0121: slot of a past-booking entry (M28). Exempt from the no-overlap
    // exclusion constraint and billed as one flat charge (slot_total), since a
    // manager may have adjusted it.
    backdated: boolean('backdated').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_booking_slots_booking').on(t.bookingId),
    index('idx_booking_slots_resource_time').on(t.resourceId, t.startsAt),
    // 0122 — tenant-wide time-range scans (M34 bookings date presets).
    index('idx_booking_slots_tenant_starts').on(t.tenantId, t.startsAt),
    index('idx_booking_slots_tenant_ends').on(t.tenantId, t.endsAt),
  ],
)

// M33 #1 (0108): owner-defined priced add-on catalog per resource type
// (camera, lens, extra equipment…). Catalog is per type but STOCK is pooled
// per BRANCH — resourceTypes has no branch column, so the row carries its own
// explicit branchId. Flat rate only: 'hour' or 'day'.
export const resourceTypeAddons = pgTable(
  'resource_type_addons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    resourceTypeId: uuid('resource_type_id')
      .notNull()
      .references(() => resourceTypes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    rateUnit: text('rate_unit').$type<'hour' | 'day'>().notNull().default('hour'),
    rate: numeric('rate', { precision: 10, scale: 2 }).notNull(),
    stockQuantity: integer('stock_quantity').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('resource_type_addons_resource_type_id_branch_id_name_key').on(
      t.resourceTypeId,
      t.branchId,
      t.name,
    ),
    index('idx_resource_type_addons_tenant').on(t.tenantId),
    index('idx_resource_type_addons_type_branch').on(t.resourceTypeId, t.branchId),
  ],
)

// M33 #1 (0108): an add-on attached to a booking slot — both the stock
// reservation and the billing line item. addonName/rateUnit/rateApplied are
// snapshots frozen at attach time. addonId is ON DELETE SET NULL (mirrors
// bookingSlots.setupId): deleting a catalog entry never deletes history.
// endsAt mirrors bookingSlots.endsAt and is kept in lockstep by the app.
export const bookingAddons = pgTable(
  'booking_addons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    bookingSlotId: uuid('booking_slot_id')
      .notNull()
      .references(() => bookingSlots.id, { onDelete: 'cascade' }),
    addonId: uuid('addon_id').references(() => resourceTypeAddons.id, { onDelete: 'set null' }),
    addonName: text('addon_name').notNull(),
    rateUnit: text('rate_unit').$type<'hour' | 'day'>().notNull(),
    rateApplied: numeric('rate_applied', { precision: 10, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    // Null for an open-tab walk-in until checkout, same as bookingSlots.endsAt.
    endsAt: timestamp('ends_at', { withTimezone: true }),
    lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('idx_booking_addons_booking').on(t.bookingId),
    index('idx_booking_addons_slot').on(t.bookingSlotId),
    index('idx_booking_addons_addon_time').on(t.addonId, t.startsAt),
  ],
)

// ── employee management (migration 0006) ────────────────────────────────────
export const attendance = pgTable(
  'attendance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    workDate: date('work_date').notNull(),
    clockIn: timestamp('clock_in', { withTimezone: true }),
    clockOut: timestamp('clock_out', { withTimezone: true }),
    isManual: boolean('is_manual').notNull().default(false),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_attendance_date').on(t.tenantId, t.workDate),
    index('idx_attendance_member').on(t.membershipId),
  ],
)

// ── shifts & roster (migration 0007) ─────────────────────────────────────────
export const shiftType = pgEnum('shift_type', ['morning', 'evening', 'night'])

export const rosters = pgTable(
  'rosters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    weekStart: date('week_start').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('rosters_branch_week_key').on(t.branchId, t.weekStart)],
)

// Reusable named shifts (migration 0189). A shift snapshots these values when it is created, so
// editing or deactivating a template never rewrites existing assignments.
export const shiftTemplates = pgTable(
  'shift_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    type: shiftType('type').notNull().default('morning'),
    starts: time('starts').notNull(),
    ends: time('ends').notNull(),
    breakMinutes: integer('break_minutes').notNull().default(0),
    breakPaid: boolean('break_paid').notNull().default(false),
    description: text('description'),
    color: text('color'),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_shift_templates_tenant').on(t.tenantId, t.isActive)],
)

export const recurringSchedules = pgTable(
  'recurring_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    status: text('status').$type<'active' | 'paused' | 'ended'>().notNull().default('active'),
    note: text('note'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_recurring_schedules_member').on(t.tenantId, t.membershipId, t.status)],
)

export const recurringScheduleDays = pgTable(
  'recurring_schedule_days',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    scheduleId: uuid('schedule_id')
      .notNull()
      .references(() => recurringSchedules.id, { onDelete: 'cascade' }),
    /** ISO weekday: 1 = Monday … 7 = Sunday. */
    weekday: smallint('weekday').notNull(),
    kind: text('kind').$type<'shift' | 'off'>().notNull(),
    templateId: uuid('template_id').references(() => shiftTemplates.id, { onDelete: 'restrict' }),
  },
  (t) => [unique('recurring_schedule_days_schedule_id_weekday_key').on(t.scheduleId, t.weekday)],
)

export const shifts = pgTable(
  'shifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    rosterId: uuid('roster_id').references(() => rosters.id, { onDelete: 'set null' }),
    shiftDate: date('shift_date').notNull(),
    /** Colour family; null for a Weekly Off. */
    type: shiftType('type'),
    /** Null for a Weekly Off. `ends <= starts` means the shift ends the next day. */
    starts: time('starts'),
    ends: time('ends'),
    /** 'work' or 'weekly_off' — a Weekly Off is a deliberate row, distinct from an empty day. */
    kind: text('kind').$type<'work' | 'weekly_off'>().notNull().default('work'),
    status: text('status').$type<'scheduled' | 'cancelled'>().notNull().default('scheduled'),
    source: text('source').$type<'manual' | 'recurring' | 'copy' | 'bulk'>().notNull().default('manual'),
    templateId: uuid('template_id').references(() => shiftTemplates.id, { onDelete: 'set null' }),
    shiftName: text('shift_name'),
    breakMinutes: integer('break_minutes').notNull().default(0),
    breakPaid: boolean('break_paid').notNull().default(false),
    note: text('note'),
    overrideReason: text('override_reason'),
    recurringScheduleId: uuid('recurring_schedule_id').references(() => recurringSchedules.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_shifts_member_date').on(t.membershipId, t.shiftDate),
    index('idx_shifts_branch_date').on(t.tenantId, t.branchId, t.shiftDate),
  ],
)

// Append-only trail of every change to a shift (select + insert only for arena_app).
export const shiftHistory = pgTable(
  'shift_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id'),
    membershipId: uuid('membership_id'),
    branchId: uuid('branch_id'),
    shiftDate: date('shift_date'),
    action: text('action').notNull(),
    before: jsonb('before').$type<Record<string, unknown> | null>(),
    after: jsonb('after').$type<Record<string, unknown> | null>(),
    reason: text('reason'),
    actorMembershipId: uuid('actor_membership_id').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_shift_history_shift').on(t.tenantId, t.shiftId, t.createdAt),
    index('idx_shift_history_member').on(t.tenantId, t.membershipId, t.shiftDate),
  ],
)

// ── tasks (migration 0008) ───────────────────────────────────────────────────
export const taskStatus = pgEnum('task_status', ['open', 'in_progress', 'done'])

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    assignedTo: uuid('assigned_to').references(() => memberships.id, { onDelete: 'set null' }),
    status: taskStatus('status').notNull().default('open'),
    dueDate: date('due_date'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_tasks_assignee').on(t.assignedTo)],
)

/**
 * A named pay component — HRA, PF, etc. `amount` is numeric(10,2)-shaped as a
 * string, same convention as TaxBreakupLine below: money in JSON is never a
 * float.
 */
export type SalaryComponent = {
  label: string
  amount: string
}

// ── salary structures (migration 0027) ──────────────────────────────────────
// Versioned by effective_from — see 0027_salary_structures.sql for why a raise
// is a new row rather than an edit of the old one.
export const salaryStructures = pgTable(
  'salary_structures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    base: numeric('base', { precision: 10, scale: 2 }).notNull().default('0'),
    allowances: jsonb('allowances').$type<SalaryComponent[]>().notNull().default([]),
    deductions: jsonb('deductions').$type<SalaryComponent[]>().notNull().default([]),
    effectiveFrom: date('effective_from').notNull(),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('salary_structures_member_effective_key').on(t.membershipId, t.effectiveFrom),
    index('idx_salary_structures_member').on(t.membershipId, t.effectiveFrom),
  ],
)

// ── employee advances (migration 0028) ───────────────────────────────────────
// The plan (this table) vs. the ledger (employeeAdvanceRecoveries) — outstanding
// is always derived as amount minus the sum of recoveries, never stored. See
// 0028_employee_advances.sql for why the recoveries grant is insert-only.
export const employeeAdvances = pgTable(
  'employee_advances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    instalmentAmount: numeric('instalment_amount', { precision: 10, scale: 2 }).notNull(),
    note: text('note'),
    givenAt: date('given_at').notNull(),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('employee_advances_tenant_id_key').on(t.tenantId, t.id),
    index('idx_employee_advances_member').on(t.membershipId),
  ],
)

export const employeeAdvanceRecoveries = pgTable(
  'employee_advance_recoveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    advanceId: uuid('advance_id').notNull(),
    // Signed like wallet/loyalty: positive = recovery, negative = a
    // correction. Never updated or deleted — see the migration.
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    sourceType: text('source_type'),
    sourceId: uuid('source_id'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'employee_advance_recoveries_advance_tenant_fkey',
      columns: [t.tenantId, t.advanceId],
      foreignColumns: [employeeAdvances.tenantId, employeeAdvances.id],
    }).onDelete('cascade'),
    index('idx_employee_advance_recoveries_advance').on(t.advanceId),
  ],
)

// ── payslips (migration 0029, RLS widened 0030) ──────────────────────────────
// The payroll run's output — a frozen snapshot per (membership, period), never
// rewritten by a later salary-structure edit or attendance correction. See
// 0029_payroll_runs.sql for the idempotency and net-pay-floor reasoning.
// SELECT is self-service (a staff member sees their own rows) plus
// owner/manager (see everyone's) — see 0030_payslips_self_view.sql. INSERT
// stays owner-only: only the payroll run writes these.
export const payslips = pgTable(
  'payslips',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    /** Calendar month this payslip covers, 'YYYY-MM'. */
    period: text('period').notNull(),
    base: numeric('base', { precision: 10, scale: 2 }).notNull(),
    allowances: jsonb('allowances').$type<SalaryComponent[]>().notNull().default([]),
    deductions: jsonb('deductions').$type<SalaryComponent[]>().notNull().default([]),
    daysInPeriod: smallint('days_in_period').notNull(),
    daysPresent: smallint('days_present').notNull(),
    gross: numeric('gross', { precision: 10, scale: 2 }).notNull(),
    deductionsTotal: numeric('deductions_total', { precision: 10, scale: 2 })
      .notNull()
      .default('0'),
    advanceInstalment: numeric('advance_instalment', { precision: 10, scale: 2 })
      .notNull()
      .default('0'),
    netPay: numeric('net_pay', { precision: 10, scale: 2 }).notNull().default('0'),
    /** M20 (0156): tips paid on this payslip — NOT part of gross / net_pay. */
    tipPayout: numeric('tip_payout', { precision: 10, scale: 2 }).notNull().default('0'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('payslips_membership_period_key').on(t.membershipId, t.period),
    index('idx_payslips_tenant_period').on(t.tenantId, t.period),
    index('idx_payslips_member').on(t.membershipId),
  ],
)

// ── tax rates (migration 0009; appliesTo added in migration 0092) ────────────
/** What a tax_rates row is eligible to be attached to (migration 0092) — gates
 *  the tax-rate picker on menu items ('food'/'both') and resource types
 *  ('resources'/'both') so an owner can't put a devices-only GST slab on a
 *  menu item or vice versa. Existing rows default to 'food', since that was
 *  the only thing a tax rate could be attached to before this column existed. */
export const taxRateAppliesTo = pgEnum('tax_rate_applies_to', ['food', 'resources', 'both'])

export const taxRates = pgTable(
  'tax_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    percent: numeric('percent', { precision: 5, scale: 2 }).notNull(),
    appliesTo: taxRateAppliesTo('applies_to').notNull().default('food'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('tax_rates_tenant_name_key').on(t.tenantId, t.name)],
)

// ── menu (migration 0010) ────────────────────────────────────────────────────
export const menuItemStatus = pgEnum('menu_item_status', ['available', 'out_of_stock', 'hidden'])
export const discountType = pgEnum('discount_type', ['percentage', 'fixed'])

export const menuCategories = pgTable(
  'menu_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    // Default station for the category's dishes (migration 0148).
    stationId: uuid('station_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('menu_categories_tenant_name_key').on(t.tenantId, t.name)],
)

export const menuItems = pgTable(
  'menu_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => menuCategories.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    price: numeric('price', { precision: 10, scale: 2 }).notNull(),
    taxRateId: uuid('tax_rate_id').references(() => taxRates.id, { onDelete: 'set null' }),
    status: menuItemStatus('status').notNull().default('available'),
    imageUrl: text('image_url'),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    happyHourEligible: boolean('happy_hour_eligible').notNull().default(false),
    // Where this dish is made (migration 0148); falls back to the category's.
    stationId: uuid('station_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_menu_items_tenant').on(t.tenantId, t.categoryId)],
)

// ── modifiers (migration 0076) ───────────────────────────────────────────────
// Structured per-item choices — size, add-ons, "no onions" — as opposed to
// specialInstructions' free text. A group (e.g. "Size") holds options (e.g.
// "Small"/"Large", each with its own price_delta); menu_item_modifier_groups
// is the many-to-many attaching groups to the items that offer them, so
// "Spice Level" can be defined once and reused across a dozen dishes.
export const modifierGroups = pgTable(
  'modifier_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // How many options from this group an order must/may carry. `required`
    // is a display convenience (minSelect >= 1 is the actual enforcement,
    // re-derived in lib/orders/service.ts — never trust this flag alone).
    minSelect: integer('min_select').notNull().default(0),
    maxSelect: integer('max_select').notNull().default(1),
    required: boolean('required').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('modifier_groups_tenant_name_key').on(t.tenantId, t.name)],
)

export const modifierOptions = pgTable(
  'modifier_options',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id')
      .notNull()
      .references(() => modifierGroups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    priceDelta: numeric('price_delta', { precision: 10, scale: 2 }).notNull().default('0'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_modifier_options_group').on(t.groupId)],
)

export const menuItemModifierGroups = pgTable(
  'menu_item_modifier_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id')
      .notNull()
      .references(() => menuItems.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id')
      .notNull()
      .references(() => modifierGroups.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    unique('menu_item_modifier_groups_item_group_key').on(t.menuItemId, t.groupId),
    index('idx_menu_item_modifier_groups_item').on(t.menuItemId),
  ],
)

export const happyHours = pgTable('happy_hours', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  daysOfWeek: smallint('days_of_week').array().notNull().default([]),
  startTime: time('start_time').notNull(),
  endTime: time('end_time').notNull(),
  discountType: discountType('discount_type').notNull(),
  discountValue: numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── orders (migration 0012) ──────────────────────────────────────────────────
export const orderStatus = pgEnum('order_status', ['open', 'billed', 'cancelled'])
// Who placed it (migration 0054) — 'staff' for the POS flow, 'online' for a
// customer ordering from a station's QR entry point.
export const orderChannel = pgEnum('order_channel', ['staff', 'online'])
// Staff accept/reject gate for online orders (migration 0057) — defaults to
// 'accepted' so every staff/POS order (and every pre-existing row) skips the
// gate entirely; only an online order can ever be inserted as 'pending'.
// 'awaiting_payment' (migration 0058) — a standalone pay-now order between
// being placed and its webhook confirming payment. Distinct from 'pending'
// (the staff accept/reject queue) and invisible to it the same way; distinct
// from 'accepted' (visible to /kitchen) until the webhook flips it there.
export const orderAcceptanceStatus = pgEnum('order_acceptance_status', [
  'pending',
  'accepted',
  'rejected',
  'awaiting_payment',
])

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    orderNumber: text('order_number').notNull(),
    status: orderStatus('status').notNull().default('open'),
    // Attribution (migration 0054): channel always set; customerId/resourceId
    // nullable — a staff order has neither, an online order may have either
    // or both. See lib/booking/attribution.ts for how resourceId resolves
    // bookingId when the station has an active booking.
    channel: orderChannel('channel').notNull().default('staff'),
    // Accept/reject gate (migration 0057) — see lib/orders/service.ts's
    // acceptOrderCore/rejectOrderCore. rejectionReason is only ever set
    // alongside acceptanceStatus: 'rejected'.
    acceptanceStatus: orderAcceptanceStatus('acceptance_status').notNull().default('accepted'),
    rejectionReason: text('rejection_reason'),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    resourceId: uuid('resource_id').references(() => resources.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    // M20 (0157): what kind of order this is. Every pre-existing and every
    // table/booking order is 'dine_in'; takeaway and delivery have no table.
    orderType: text('order_type').$type<'dine_in' | 'takeaway' | 'delivery' | 'counter'>().notNull().default('dine_in'),
    // Post-kitchen handover only; the earlier steps are the kitchen ticket's status.
    handoverStatus: text('handover_status').$type<'out_for_delivery' | 'collected' | 'delivered'>(),
    contactName: text('contact_name'),
    contactPhone: text('contact_phone'),
    pickupAt: timestamp('pickup_at', { withTimezone: true }),
    deliveryAddress: text('delivery_address'),
    deliveryFee: numeric('delivery_fee', { precision: 10, scale: 2 }).notNull().default('0'),
    deliveryFeeTaxRate: numeric('delivery_fee_tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
    driverName: text('driver_name'),
    driverPhone: text('driver_phone'),
    handedOverAt: timestamp('handed_over_at', { withTimezone: true }),
    /** The invoice that billed this (standalone) order. */
    invoiceId: uuid('invoice_id'),
    notes: text('notes'),
    // Idempotency (migration 0065, column type fixed in 0068) — a
    // client-generated key (lib/utils/idempotency-key.ts's newIdempotencyKey,
    // NOT crypto.randomUUID — see 0068 for why), reused verbatim on any retry
    // of the SAME checkout/take-order attempt, so createOrderCore can
    // recognise a retry and hand back the original order instead of creating
    // a second one. Null for rows that predate this column.
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('orders_tenant_number_key').on(t.tenantId, t.orderNumber),
    // Target of payment_intents' composite (tenant_id, order_id) FK
    // (migration 0058) — same device bookings/invoices/payment_intents
    // themselves use for the same purpose.
    unique('orders_tenant_id_key').on(t.tenantId, t.id),
    // NULLs are never equal to each other under a UNIQUE constraint, so a
    // caller that omits idempotencyKey never collides with any other row.
    unique('orders_tenant_idempotency_key').on(t.tenantId, t.idempotencyKey),
    index('idx_orders_branch').on(t.tenantId, t.branchId),
    index('idx_orders_booking').on(t.bookingId),
    index('idx_orders_customer').on(t.tenantId, t.customerId),
    index('idx_orders_resource').on(t.resourceId),
  ],
)

// Void/comp (migration 0073). See lib/orders/service.ts's voidOrderItemCore —
// 'voided' (removed, ordered by mistake) and 'comped' (given free) are both
// excluded from billing identically; the status is only what tells them
// apart on the void/comp report (M20).
export const orderItemVoidStatus = pgEnum('order_item_void_status', ['active', 'voided', 'comped'])

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id').references(() => menuItems.id, { onDelete: 'set null' }),
    itemName: text('item_name').notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
    qty: integer('qty').notNull(),
    lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull(),
    specialInstructions: text('special_instructions'),
    // Happy-hour snapshot (migration 0021). Null when no rule applied. Frozen
    // at order time so an edited/deleted rule never reprices a past line.
    happyHourId: uuid('happy_hour_id').references(() => happyHours.id, { onDelete: 'set null' }),
    happyHourName: text('happy_hour_name'),
    originalUnitPrice: numeric('original_unit_price', { precision: 10, scale: 2 }),
    happyHourDiscountType: discountType('happy_hour_discount_type'),
    happyHourDiscountValue: numeric('happy_hour_discount_value', { precision: 10, scale: 2 }),
    voidStatus: orderItemVoidStatus('void_status').notNull().default('active'),
    voidReason: text('void_reason'),
    voidedBy: uuid('voided_by').references(() => memberships.id, { onDelete: 'set null' }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    // Seat/guest tagging (migration 0088, M18 #1) — optional 1-based seat
    // number within the booking's cover_count, set by the waiter at order
    // time so a bill can later be split "by who ordered what". Null =
    // unassigned/shared. Snapshot only; never read by pricing.
    seatNo: smallint('seat_no'),
    // Course firing (migration 0147, M19 #2). course_name is a snapshot, like
    // the price columns. 'held' lines are invisible to the cook until fired
    // (fire_order_course); every pre-existing / non-opted-in line is 'fired'.
    courseNo: smallint('course_no').notNull().default(1),
    courseName: text('course_name'),
    fireStatus: text('fire_status', { enum: ['fired', 'held'] }).notNull().default('fired'),
    firedAt: timestamp('fired_at', { withTimezone: true }),
    // Station snapshot (migration 0148): where this line is cooked, frozen at
    // order time so later menu re-mapping never re-routes a live ticket.
    stationId: uuid('station_id'),
    stationName: text('station_name'),
  },
  (t) => [index('idx_order_items_order').on(t.orderId)],
)

// ── order item modifiers (migration 0076) ───────────────────────────────────
// The chosen modifiers for one order_items line, snapshotted at order time —
// same discipline as the happy-hour columns above (group_name/option_name/
// price_delta are frozen text/numbers, never re-read from modifier_options
// later), except one-to-MANY (a burger can carry several), so a child table
// rather than more columns on order_items. modifier_option_id is kept only as
// a soft pointer (on delete set null) for reporting — nothing re-reads it to
// reprice. order_items.unit_price already has every selected delta folded in
// (see createOrderCore), so billing needs no separate awareness of this table.
export const orderItemModifiers = pgTable(
  'order_item_modifiers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    modifierOptionId: uuid('modifier_option_id').references(() => modifierOptions.id, { onDelete: 'set null' }),
    groupName: text('group_name').notNull(),
    optionName: text('option_name').notNull(),
    priceDelta: numeric('price_delta', { precision: 10, scale: 2 }).notNull(),
  },
  (t) => [index('idx_order_item_modifiers_order_item').on(t.orderItemId)],
)

// ── order item void/comp requests (migration 0074) ──────────────────────────
// A waiter-raised request awaiting manager approval — see
// lib/orders/service.ts's requestVoidOrderItemCore/decideVoidRequestCore.
// Approval flips the linked order_items row above; rejection leaves it
// untouched. Kept forever either way, for the void/comp report (M20).
export const orderItemVoidRequestMode = pgEnum('order_item_void_request_mode', ['void', 'comp'])
export const orderItemVoidRequestStatus = pgEnum('order_item_void_request_status', [
  'pending',
  'approved',
  'rejected',
])

export const orderItemVoidRequests = pgTable(
  'order_item_void_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    mode: orderItemVoidRequestMode('mode').notNull(),
    reason: text('reason').notNull(),
    status: orderItemVoidRequestStatus('status').notNull().default('pending'),
    requestedBy: uuid('requested_by').references(() => memberships.id, { onDelete: 'set null' }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => memberships.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note'),
  },
  (t) => [index('idx_order_item_void_requests_pending').on(t.tenantId, t.requestedAt)],
)

// ── kots (migration 0013) ────────────────────────────────────────────────────
export const kotStatus = pgEnum('kot_status', [
  'pending',
  'preparing',
  'ready',
  'served',
  'cancelled',
])

export const kots = pgTable(
  'kots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    kotNumber: text('kot_number').notNull(),
    status: kotStatus('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('kots_tenant_number_key').on(t.tenantId, t.kotNumber),
    index('idx_kots_open').on(t.tenantId, t.branchId, t.status),
  ],
)

// ── kitchen_stations (migration 0148) ────────────────────────────────────────
export const kitchenStations = pgTable('kitchen_stations', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  // Kitchen printer for this station's tickets (migration 0149); null = default.
  printerId: uuid('printer_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── printers + print_jobs (migration 0149) ───────────────────────────────────
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  },
})

export const printers = pgTable('printers', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['kitchen', 'receipt'] }).notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  paperChars: integer('paper_chars').notNull().default(42),
  mediaType: text('media_type').notNull().default('application/vnd.star.starprnt'),
  secretHash: text('secret_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  deviceMac: text('device_mac'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  lastStatus: text('last_status'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const printJobs = pgTable('print_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'cascade' }),
  printerId: uuid('printer_id')
    .notNull()
    .references(() => printers.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['kitchen_ticket', 'receipt', 'test'] }).notNull(),
  title: text('title').notNull(),
  kotId: uuid('kot_id'),
  invoiceId: uuid('invoice_id'),
  payload: bytea('payload').notNull(),
  status: text('status', { enum: ['pending', 'sent', 'printed', 'failed', 'cancelled'] })
    .notNull()
    .default('pending'),
  error: text('error'),
  attempts: integer('attempts').notNull().default(0),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
})

// ── kot_items (migration 0146) ───────────────────────────────────────────────
// Sparse item-level kitchen state: a row = this order line was bumped (cooked);
// no row = still outstanding. Written only by the KDS (lib/kots/kds.ts).
export const kotItems = pgTable(
  'kot_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kotId: uuid('kot_id')
      .notNull()
      .references(() => kots.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    bumpedAt: timestamp('bumped_at', { withTimezone: true }).notNull().defaultNow(),
    bumpedBy: uuid('bumped_by').references(() => memberships.id, { onDelete: 'set null' }),
  },
  (t) => [
    unique('kot_items_order_item_key').on(t.orderItemId),
    index('idx_kot_items_kot').on(t.tenantId, t.kotId),
  ],
)

// ── notifications (migration 0061) ───────────────────────────────────────────
// A minimal outbox, forward-compatible with the roadmap's eventual M3-C
// design (notification_settings + notifications + retry) — see
// lib/notifications/service.ts. No real SMS/WhatsApp provider is wired in
// yet, so every row today is expected to land at status='skipped'.
export const notificationChannel = pgEnum('notification_channel', ['sms'])
export const notificationStatus = pgEnum('notification_status', ['sent', 'skipped', 'failed'])

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    channel: notificationChannel('channel').notNull(),
    kind: text('kind').notNull(),
    recipientPhone: text('recipient_phone'),
    messageBody: text('message_body').notNull(),
    status: notificationStatus('status').notNull(),
    skipReason: text('skip_reason'),
    providerMessageId: text('provider_message_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_notifications_order').on(t.tenantId, t.orderId)],
)

// ── customer module (migration 0006) ─────────────────────────────────────────
// `phone` is stored NORMALISED to E.164 by lib/customers/phone.ts and is the
// tenant-scoped identity key — see the unique index below.
export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    name: text('name'),
    email: text('email'),
    dob: date('dob'),
    tags: text('tags').array().notNull().default([]),
    membershipStatus: text('membership_status'),
    // Explicit, revisable opt-in for "order ready" texts (migration 0061) —
    // checked by default at checkout; see lib/notifications/service.ts.
    notifyOrderReady: boolean('notify_order_ready').notNull().default(true),
    /**
     * Communication preferences (migration 0048), edited by the customer in the
     * portal. Consent for messages about their OWN bookings — not a marketing
     * opt-in — which is why both default to true rather than false.
     */
    smsOptIn: boolean('sms_opt_in').notNull().default(true),
    emailOptIn: boolean('email_opt_in').notNull().default(true),
  /**
   * When this customer said they had left a Google review (0141).
   *
   * SELF-DECLARED. Google provides no per-customer submission signal for a
   * review-link flow, so this records the customer's own confirmation and
   * nothing stronger. Null = the prompt is still pending.
   */
  googleReviewPromptCompletedAt: timestamp('google_review_prompt_completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('customers_tenant_phone_key').on(t.tenantId, t.phone),
    index('idx_customers_tenant').on(t.tenantId),
  ],
)

export const customerNotes = pgTable(
  'customer_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Notes are editable (migration 0009); the set_updated_at() trigger keeps
    // this fresh, so app code never writes it.
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_customer_notes_customer').on(t.customerId)],
)

// Append-only ledger. `amount` is signed (+ credit / − debit); the wallet
// balance is sum(amount) — there is deliberately no balance column.
export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    reason: text('reason'),
    sourceType: text('source_type'),
    sourceId: uuid('source_id'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_wallet_tx_customer').on(t.customerId)],
)

// Append-only ledger. `points` is signed (+ earned / − redeemed); the loyalty
// balance is sum(points) — there is deliberately no total column.
export const loyaltyTransactions = pgTable(
  'loyalty_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    points: integer('points').notNull(),
    reason: text('reason'),
    sourceType: text('source_type'),
    sourceId: uuid('source_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_loyalty_tx_customer').on(t.customerId),
    // THE idempotency rule (0029): one entry per (tenant, purpose, source),
    // so an invoice can earn once and be redeemed against once.
    uniqueIndex('idx_loyalty_tx_source')
      .on(t.tenantId, t.sourceType, t.sourceId)
      .where(sql`${t.sourceId} is not null`),
    index('idx_loyalty_tx_tenant_customer').on(t.tenantId, t.customerId),
  ],
)

// ── customer auth (migration 0044) ───────────────────────────────────────────
// The customer-portal twin of `sessions`/`users` above. Separate tables,
// separate cookie, separate resolver — a staff token is meaningless here and a
// customer token is meaningless to the staff surface.

// Short-lived phone-verification challenge. `codeHash` is an HMAC-SHA-256 of
// the issued code (lib/otp/challenge.ts) — the code itself is never stored.
export const customerOtpChallenges = pgTable(
  'customer_otp_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Always E.164, same CHECK as customers.phone. */
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_customer_otp_tenant_phone').on(t.tenantId, t.phone, t.createdAt),
    index('idx_customer_otp_expires').on(t.expiresAt),
  ],
)

// Reached ONLY through the owner connection (not granted to arena_app), exactly
// like `sessions`. `id` is the SHA-256 of the token held in the cookie.
export const customerSessions = pgTable(
  'customer_sessions',
  {
    id: text('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // (tenant_id, customer_id) → customers(tenant_id, id): a session pointing
    // at another tenant's customer is structurally impossible (0016's trick).
    foreignKey({
      name: 'customer_sessions_customer_tenant_fkey',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('cascade'),
    index('idx_customer_sessions_customer').on(t.tenantId, t.customerId),
    index('idx_customer_sessions_expires').on(t.expiresAt),
  ],
)

// ── business profile (migration 0012) ────────────────────────────────────────
// The tenant's legal identity, as printed on a GST invoice. `tenantId` is the
// primary key, so there is exactly one row per tenant by construction.
export const businessProfiles = pgTable('business_profiles', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  legalName: text('legal_name'),
  gstin: text('gstin'),
  address: text('address'),
  logoUrl: text('logo_url'),
  /** Feeds invoice numbering. Capped at 4 chars — see the migration's CHECK. */
  invoicePrefix: text('invoice_prefix').notNull().default('INV'),
  placeOfSupply: text('place_of_supply'),
  // Service charge (migration 0090, M18 #3). 0 = off. serviceChargeTaxRateId
  // ties the rate to one of the tenant's OWN tax_rates rather than a
  // free-typed number — null means the service charge is deliberately
  // untaxed, not unconfigured.
  serviceChargePercent: numeric('service_charge_percent', { precision: 5, scale: 2 }).notNull().default('0'),
  serviceChargeTaxRateId: uuid('service_charge_tax_rate_id').references(() => taxRates.id, { onDelete: 'set null' }),
  // M22 #1 (0095): weekday numbers (0=Sun...6=Sat, JS getDay convention)
  // this tenant treats as weekend for pricing. Default {0,6} (Sat+Sun).
  weekendDays: smallint('weekend_days').array().notNull().default([0, 6]),
  /**
   * Canonical WhatsApp group invite, or null (migration 0140). Host-pinned by a
   * CHECK because the public confirmation page redirects to it automatically —
   * see lib/settings/whatsapp-group.ts for the one shared rule.
   */
  whatsappGroupUrl: text('whatsapp_group_url'),
  /** Whether the confirmation page offers the group. Never true without a URL. */
  whatsappGroupEnabled: boolean('whatsapp_group_enabled').notNull().default(false),
  /** Canonical Google review link, or null (0141). Host-pinned by CHECK. */
  googleReviewUrl: text('google_review_url'),
  /** Whether eligible customers see the review prompt. Never true without a URL. */
  googleReviewEnabled: boolean('google_review_enabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const businessProfilesRelations = relations(businessProfiles, ({ one }) => ({
  tenant: one(tenants, { fields: [businessProfiles.tenantId], references: [tenants.id] }),
}))

// ── promo codes (migration 0011) ─────────────────────────────────────────────
// Declared before `invoices` because invoices carries the composite FK onto it.
// `discountType` is the SAME Postgres enum the happy-hours module declares above
// (both are 'percentage' | 'fixed'), so it is declared once and shared — and
// migration 0011 creates the type guarded, in case 0010_menu got there first.
//
// `code` is matched case-insensitively: the unique index is on upper(code), so
// WELCOME10 / welcome10 / Welcome10 are one promo per tenant, while the same
// string in another tenant is a different promo.
export const promoCodes = pgTable(
  'promo_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    discountType: discountType('discount_type').notNull(),
    discountValue: numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
    /** null = unlimited. */
    maxUses: integer('max_uses'),
    uses: integer('uses').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Target of the composite (tenant_id, promo_code_id) FK on invoices.
    unique('promo_codes_tenant_id_key').on(t.tenantId, t.id),
    uniqueIndex('idx_promo_code').on(t.tenantId, sql`upper(${t.code})`),
  ],
)

// ── webhook delivery log (migration 0024) ────────────────────────────────────
// One row per verified gateway delivery. `event_id` is the DELIVERY identity
// (cheap replay short-circuit + audit); payment idempotency lives on
// payment_intents.gateway_payment_id, which is the MONEY identity.
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gateway: text('gateway').notNull().default('razorpay'),
    eventId: text('event_id'),
    eventType: text('event_type').notNull(),
    /** Resolved from our own payment intent, never from the payload. */
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    orderId: text('order_id'),
    paymentId: text('payment_id'),
    /** 'processed' | 'duplicate' | 'ignored' | 'rejected' */
    outcome: text('outcome').notNull(),
    /**
     * The Razorpay SUBSCRIPTION this delivery concerned (migration 0080), for
     * the platform billing stream (`gateway = 'platform_razorpay'`). Null for
     * the tenant deposit stream, which has orders instead — `order_id` is
     * deliberately not overloaded to carry a subscription id.
     */
    subscriptionId: text('subscription_id'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idx_webhook_events_event')
      .on(t.gateway, t.eventId)
      .where(sql`${t.eventId} is not null`),
    index('idx_webhook_events_tenant').on(t.tenantId, t.receivedAt),
    index('idx_webhook_events_subscription')
      .on(t.gateway, t.subscriptionId)
      .where(sql`${t.subscriptionId} is not null`),
  ],
)

// ── payment intents (migration 0023) ─────────────────────────────────────────
// A gateway order awaiting confirmation. Created by AROS-49 when a deposit
// checkout is opened; settled by AROS-50 when the webhook signature verifies.
// `status` stays 'pending' here — creating an order is not receiving money.
export const paymentIntentStatus = pgEnum('payment_intent_status', [
  'pending',
  'paid',
  'failed',
  'cancelled',
])
// 'order_payment' (migration 0058) — pay-now for a standalone order with no
// booking to add-to-bill against. See payment_intents' order_id/booking_id
// note below for how the two purposes stay mutually exclusive.
export const paymentIntentPurpose = pgEnum('payment_intent_purpose', [
  'booking_deposit',
  'order_payment',
  // An event entry fee (migration 0128) — the third target, same table, same
  // webhook, same tenant BYO credentials.
  'event_registration',
])

export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    // Exactly one of bookingId/orderId is set (migration 0058's
    // payment_intents_exactly_one_target check) — a booking deposit or a
    // standalone order's pay-now, never both, never neither.
    bookingId: uuid('booking_id'),
    orderId: uuid('order_id'),
    // The third target (migration 0128) — an event entry fee. Same one-of-N
    // rule: payment_intents_exactly_one_target now counts three columns.
    eventRegistrationId: uuid('event_registration_id'),
    purpose: paymentIntentPurpose('purpose').notNull().default('booking_deposit'),
    gateway: text('gateway').notNull().default('razorpay'),
    /** Razorpay `order_…`. Written only after the gateway call returns. */
    gatewayOrderId: text('gateway_order_id').notNull(),
    /** Filled by AROS-50 from the verified webhook, never at order creation. */
    gatewayPaymentId: text('gateway_payment_id'),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    status: paymentIntentStatus('status').notNull().default('pending'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('payment_intents_tenant_id_key').on(t.tenantId, t.id),
    foreignKey({
      name: 'payment_intents_booking_tenant_fkey',
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'payment_intents_order_tenant_fkey',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [orders.tenantId, orders.id],
    }).onDelete('cascade'),
    // At most ONE pending intent per booking+purpose, and separately at most
    // ONE per order+purpose — the idempotency rule, split in two (migration
    // 0058) because bookingId/orderId are each null on the other's rows and a
    // single index could no longer assume bookingId was always set.
    uniqueIndex('idx_payment_intents_one_pending_booking')
      .on(t.tenantId, t.bookingId, t.purpose)
      .where(sql`${t.status} = 'pending' and ${t.bookingId} is not null`),
    uniqueIndex('idx_payment_intents_one_pending_order')
      .on(t.tenantId, t.orderId, t.purpose)
      .where(sql`${t.status} = 'pending' and ${t.orderId} is not null`),
    // AROS-50's webhook lookup. Deliberately not tenant-scoped: a Razorpay
    // order id is globally unique and must resolve to exactly one intent.
    uniqueIndex('idx_payment_intents_gateway_order').on(t.gateway, t.gatewayOrderId),
    // AROS-50's idempotency guarantee: one Razorpay payment settles one intent,
    // enforced by Postgres so concurrent deliveries cannot both win.
    uniqueIndex('idx_payment_intents_gateway_payment')
      .on(t.gateway, t.gatewayPaymentId)
      .where(sql`${t.gatewayPaymentId} is not null`),
    uniqueIndex('idx_payment_intents_one_pending_event_registration')
      .on(t.tenantId, t.eventRegistrationId, t.purpose)
      .where(sql`${t.status} = 'pending' and ${t.eventRegistrationId} is not null`),
    index('idx_payment_intents_booking').on(t.tenantId, t.bookingId),
    index('idx_payment_intents_order').on(t.tenantId, t.orderId),
    index('idx_payment_intents_event_registration').on(t.tenantId, t.eventRegistrationId),
  ],
)

// ── customer memberships (migration 0026) ────────────────────────────────────
// A plan a customer has BOUGHT, as opposed to membershipPlans (what the venue
// sells) and memberships (a staff seat). Every benefit column is a SNAPSHOT
// taken at purchase: repricing the plan later must not change what an existing
// member already paid for, so no benefit is ever read through `planId`.
export const customerMembershipStatus = pgEnum('customer_membership_status', [
  'active',
  'expired',
  'cancelled',
])

export const customerMemberships = pgTable(
  'customer_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').notNull(),
    /** Provenance only — never the source of a benefit value. */
    planId: uuid('plan_id').notNull(),

    // ── snapshot, mirroring membershipPlans exactly ────────────────────────
    planName: text('plan_name').notNull(),
    pricePaid: numeric('price_paid', { precision: 10, scale: 2 }).notNull(),
    durationMonths: integer('duration_months').notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    freeHours: numeric('free_hours', { precision: 10, scale: 2 }).notNull().default('0'),
    walletCredit: numeric('wallet_credit', { precision: 10, scale: 2 }).notNull().default('0'),
    /** Drawdown of the free-hours benefit; consumed by AROS-61. */
    freeHoursUsed: numeric('free_hours_used', { precision: 10, scale: 2 }).notNull().default('0'),

    // ── lifecycle ───────────────────────────────────────────────────────────
    status: customerMembershipStatus('status').notNull().default('active'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),

    /** Reserved for the ticket that adds a non-booking GST invoice path. */
    invoiceId: uuid('invoice_id'),
    soldBy: uuid('sold_by').references(() => memberships.id, { onDelete: 'set null' }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('customer_memberships_tenant_id_key').on(t.tenantId, t.id),
    foreignKey({
      name: 'customer_memberships_customer_tenant_fkey',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'customer_memberships_plan_tenant_fkey',
      columns: [t.tenantId, t.planId],
      foreignColumns: [membershipPlans.tenantId, membershipPlans.id],
    }),
    // At most ONE active membership per customer — what makes "which discount
    // applies?" have a single answer.
    uniqueIndex('idx_customer_memberships_one_active')
      .on(t.tenantId, t.customerId)
      .where(sql`${t.status} = 'active'`),
    index('idx_customer_memberships_customer').on(t.tenantId, t.customerId, t.startsAt),
    index('idx_customer_memberships_expiry').on(t.tenantId, t.status, t.expiresAt),
    index('idx_customer_memberships_plan').on(t.tenantId, t.planId),
  ],
)

// ── booking cancellation settings (migration 0047) ───────────────────────────
// The per-tenant self-service cancellation rule, read by the customer portal.
// tenant_id IS the primary key, so there is exactly one row per tenant by
// construction — the same shape loyalty_settings and payment_settings use.
// A tenant with no row falls back to the defaults encoded here.
export const bookingCancellationSettings = pgTable('booking_cancellation_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  customerCancellationEnabled: boolean('customer_cancellation_enabled').notNull().default(true),
  /** Hours before the start time after which self-service cancellation closes. */
  cutoffHours: integer('cutoff_hours').notNull().default(24),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── loyalty tiers (migration 0049) ───────────────────────────────────────────
// The per-tenant tier ladder. A tier is DERIVED from the ledger on read — there
// is no tier column on customers and no cached points total anywhere. Thresholds
// are compared against LIFETIME POINTS EARNED, not the spendable balance; see
// lib/loyalty/tiers.ts for why those differ.
export const loyaltyTiers = pgTable(
  'loyalty_tiers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Lifetime points earned at or above which this tier is held. */
    threshold: integer('threshold').notNull(),
    /** Display only — this ticket carries no benefit LOGIC. */
    perk: text('perk'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Makes "the highest qualifying tier" a single unambiguous answer.
    unique('loyalty_tiers_tenant_threshold_key').on(t.tenantId, t.threshold),
    unique('loyalty_tiers_tenant_name_key').on(t.tenantId, t.name),
    index('idx_loyalty_tiers_tenant').on(t.tenantId, t.threshold),
  ],
)

// ── loyalty settings (migration 0029) ───────────────────────────────────────────────────────────────────────────────
// The per-tenant earn/redeem rule. The LEDGER (loyaltyTransactions, 0007) stays
// the source of truth for the balance; this only says how points are earned and
// what they are worth. Defaults encode "1 point per ₹100" and "1 point = ₹1".
export const loyaltySettings = pgTable('loyalty_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  pointsPerUnit: integer('points_per_unit').notNull().default(1),
  unitAmount: numeric('unit_amount', { precision: 10, scale: 2 }).notNull().default('100.00'),
  pointValue: numeric('point_value', { precision: 10, scale: 2 }).notNull().default('1.00'),
  minRedeemPoints: integer('min_redeem_points').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── order settings (migration 0057) ──────────────────────────────────────────
// Singleton per tenant, same shape as loyaltySettings above. Off by default —
// a venue must opt in to skipping the accept/reject step for an online order.
export const orderSettings = pgTable('order_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  autoAcceptOnlineOrders: boolean('auto_accept_online_orders').notNull().default(false),
  // Kitchen Display System opt-in + timer colour thresholds (migration 0146).
  kdsEnabled: boolean('kds_enabled').notNull().default(false),
  kdsWarnMinutes: integer('kds_warn_minutes').notNull().default(8),
  kdsLateMinutes: integer('kds_late_minutes').notNull().default(15),
  // Course firing opt-in (migration 0147); only effective with kdsEnabled.
  coursesEnabled: boolean('courses_enabled').notNull().default(false),
  courseNames: text('course_names').array().notNull().default(['Starters', 'Mains', 'Desserts']),
  // Station routing opt-in (migration 0148); only effective with kdsEnabled.
  stationsEnabled: boolean('stations_enabled').notNull().default(false),
  // Takeaway / delivery (migration 0157): staff-created typed orders, default off.
  takeawayEnabled: boolean('takeaway_enabled').notNull().default(false),
  deliveryEnabled: boolean('delivery_enabled').notNull().default(false),
  defaultDeliveryFee: numeric('default_delivery_fee', { precision: 10, scale: 2 }).notNull().default('0'),
  deliveryFeeTaxRate: numeric('delivery_fee_tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── payment settings (migration 0022) ────────────────────────────────────────
// Per-tenant Razorpay credentials. `razorpayKeyId` is publishable (Checkout
// needs it in the browser); `razorpayKeySecretEncrypted` holds AES-256-GCM
// ciphertext from lib/security/encryption.ts and must NEVER be selected into
// anything client-facing. Read it only through
// lib/settings/razorpay-credentials.ts, which decrypts server-side.
export const paymentSettings = pgTable('payment_settings', {
  // tenant_id IS the primary key: exactly one row per tenant.
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  razorpayKeyId: text('razorpay_key_id'),
  razorpayKeySecretEncrypted: text('razorpay_key_secret_encrypted'),
  /**
   * The WEBHOOK signing secret (migration 0024) — a separate Razorpay
   * credential from the API key secret above, with its own rotation. Same
   * AES-256-GCM storage contract; never selected into anything client-facing.
   */
  razorpayWebhookSecretEncrypted: text('razorpay_webhook_secret_encrypted'),
  /** M36 #1 (migration 0114): what the storefront collects at booking time. */
  onlinePaymentMode: onlinePaymentMode('online_payment_mode').notNull().default('optional_full'),
  advanceType: advanceType('advance_type'),
  advanceValue: numeric('advance_value', { precision: 12, scale: 2 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── membership plans (migration 0021) ────────────────────────────────────────
// The CUSTOMER-facing product catalogue (Gold, Silver, …). Not to be confused
// with `memberships` above, which is a staff member's seat in a tenant.
// Benefits are structured columns so billing (AROS-61) can read them directly
// rather than parsing a JSON blob or a display string.
export const membershipPlans = pgTable(
  'membership_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    price: numeric('price', { precision: 10, scale: 2 }).notNull(),
    durationMonths: integer('duration_months').notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    freeHours: numeric('free_hours', { precision: 10, scale: 2 }).notNull().default('0'),
    walletCredit: numeric('wallet_credit', { precision: 10, scale: 2 }).notNull().default('0'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Target of the composite (tenant_id, plan_id) FK customer_memberships will carry.
    unique('membership_plans_tenant_id_key').on(t.tenantId, t.id),
    // One LIVE plan per name per tenant; retired plans keep their name for history.
    uniqueIndex('idx_membership_plans_active_name')
      .on(t.tenantId, sql`lower(btrim(${t.name}))`)
      .where(sql`${t.isActive}`),
    index('idx_membership_plans_tenant').on(t.tenantId, t.isActive),
  ],
)

// ── billing module (migration 0010) ──────────────────────────────────────────
export const invoiceStatus = pgEnum('invoice_status', ['draft', 'issued', 'paid', 'void'])
export const paymentMethod = pgEnum('payment_method', ['cash', 'card', 'upi', 'online', 'wallet'])
export const paymentStatus = pgEnum('payment_status', ['pending', 'captured', 'failed', 'refunded'])

/**
 * One line of `invoices.tax_breakup` — the per-rate GST split that adds up to
 * `tax_total`. Intra-state sales carry cgst+sgst; inter-state carry igst.
 * Amounts are strings for the same reason numeric columns are: no float money.
 *
 * `taxable` is optional: priceBill() (lib/billing/pricing.ts) returns the tax
 * split per rate but not the discounted taxable value behind each rate, and the
 * billing path must never recompute money it did not get from priceBill. When
 * per-rate taxable value is needed on the printed invoice, widen PricingResult
 * to carry it rather than deriving it at the write site.
 */
export type TaxBreakupLine = {
  rate: number
  taxable?: string
  cgst?: string
  sgst?: string
  igst?: string
}

// Money is snapshotted here and never recomputed from live prices. The
// booking/customer links are composite (tenant_id, …) FKs so a row can never
// point at another tenant's record — FKs are not subject to RLS.
export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    invoiceNumber: text('invoice_number').notNull(),
    // Nullable: a counter sale has no booking, and an invoice outlives the
    // booking/customer it was raised for (both FKs are ON DELETE SET NULL).
    bookingId: uuid('booking_id'),
    customerId: uuid('customer_id'),
    subtotal: numeric('subtotal', { precision: 10, scale: 2 }).notNull().default('0'),
    discount: numeric('discount', { precision: 10, scale: 2 }).notNull().default('0'),
    // Composite FK onto promo_codes (migration 0011) — see below.
    promoCodeId: uuid('promo_code_id'),
    /**
     * The membership benefit actually applied (migration 0027). A SNAPSHOT:
     * never recomputed, so the bill stays explicable after the membership
     * expires or the plan is repriced. `membershipDiscount` is one component
     * of `discount` above, never an extra amount alongside it.
     */
    customerMembershipId: uuid('customer_membership_id'),
    membershipDiscount: numeric('membership_discount', { precision: 10, scale: 2 })
      .notNull()
      .default('0'),
    membershipDiscountPercent: numeric('membership_discount_percent', {
      precision: 5,
      scale: 2,
    })
      .notNull()
      .default('0'),
    membershipPlanName: text('membership_plan_name'),
    /**
     * The loyalty half of `discount` (migration 0029), frozen at issue —
     * including the rate honoured, so a reprint never consults today's
     * loyalty_settings. `loyaltyPointsEarned` is filled when the invoice
     * settles.
     */
    loyaltyPointsRedeemed: integer('loyalty_points_redeemed').notNull().default(0),
    loyaltyDiscount: numeric('loyalty_discount', { precision: 10, scale: 2 })
      .notNull()
      .default('0'),
    loyaltyPointValue: numeric('loyalty_point_value', { precision: 10, scale: 2 })
      .notNull()
      .default('0'),
    loyaltyPointsEarned: integer('loyalty_points_earned').notNull().default(0),

    /**

     * Cumulative "already undone" counters (migration 0030). A refund

     * reversal writes only the DELTA against these, so reconciliation is

     * idempotent and many partial refunds sum correctly.

     */

    loyaltyPointsReversed: integer('loyalty_points_reversed').notNull().default(0),

    walletCreditReversed: numeric('wallet_credit_reversed', { precision: 10, scale: 2 })
      .notNull()

      .default('0'),
    taxTotal: numeric('tax_total', { precision: 10, scale: 2 }).notNull().default('0'),
    taxBreakup: jsonb('tax_breakup').$type<TaxBreakupLine[]>().notNull().default([]),
    total: numeric('total', { precision: 10, scale: 2 }).notNull().default('0'),
    status: invoiceStatus('status').notNull().default('draft'),
    placeOfSupply: text('place_of_supply'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    // Bill splitting (migration 0089, M18 #2). Null for every normal, unsplit
    // invoice. When set, all invoices sharing a billGroupId together cover a
    // booking's billable lines exactly once each — see lib/billing/split.ts.
    billGroupId: uuid('bill_group_id'),
    // 1-based position within billGroupId, for display ordering only
    // ("Check 2 of 3") — invoiceNumber is still assigned normally per check.
    billGroupSeq: smallint('bill_group_seq'),
    // Service charge (migration 0090, M18 #3) — a frozen snapshot of the
    // business_profiles config as it was when this bill was raised, same
    // discipline as membershipDiscount/membershipDiscountPercent. Already
    // folded into taxTotal/taxBreakup/total above, never a separate figure
    // to add on top — see lib/billing/invoice.ts.
    serviceChargePercent: numeric('service_charge_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    serviceChargeAmount: numeric('service_charge_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    serviceChargeTaxPercent: numeric('service_charge_tax_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    // Running aggregate of tipAmount across this invoice's own captured
    // payments (M18 #3) — incremented transactionally alongside each
    // tip-bearing payment insert, never independently computed. NOT part of
    // total/balance: a tip is extra money on top, never counted toward
    // settling the bill. See lib/billing/payments.ts.
    tipAmount: numeric('tip_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    // Bill-level comp/discount (migration 0091, M18 #5) — a manager-
    // authorised write-off on top of the whole bill. One component of
    // `discount` above (like membershipDiscount/loyaltyDiscount), never an
    // extra amount alongside it. Restaurant tenants only — 0 for every other
    // industry. See lib/billing/invoice.ts.
    compAmount: numeric('comp_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    compReason: text('comp_reason'),
    compedByMembershipId: uuid('comped_by_membership_id').references(() => memberships.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('invoices_tenant_number_key').on(t.tenantId, t.invoiceNumber),
    // Target of the composite FKs on invoice_items and payments.
    unique('invoices_tenant_id_key').on(t.tenantId, t.id),
    index('idx_invoices_bill_group').on(t.tenantId, t.billGroupId).where(sql`${t.billGroupId} is not null`),
    foreignKey({
      name: 'invoices_booking_tenant_fkey',
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }),
    foreignKey({
      name: 'invoices_customer_tenant_fkey',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }),
    // Composite so an invoice can never cite another tenant's promo (0011).
    foreignKey({
      name: 'invoices_promo_fk',
      columns: [t.tenantId, t.promoCodeId],
      foreignColumns: [promoCodes.tenantId, promoCodes.id],
    }),
    index('idx_invoices_branch').on(t.tenantId, t.branchId),
  ],
)

// Every column is a snapshot. `sourceId` is a soft pointer at whatever produced
// the line (booking slot, order item, membership) — deliberately no FK, so the
// line survives that row's deletion.
export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').notNull(),
    // Mirrors invoice_items_kind_check. 'wallet_topup' (migration 0028) is money
    // received in ADVANCE, not revenue — kept distinct so reporting can exclude
    // it from sales. 'service_charge' (migration 0090, M18 #3) is the venue's
    // own add-on, kept distinct from 'adjustment' so reporting can separate
    // "what did we sell" from "what did we add on top".
    kind: text('kind')
      .$type<'booking' | 'food' | 'membership' | 'adjustment' | 'wallet_topup' | 'service_charge' | 'addon' | 'delivery'>()
      .notNull(),
    sourceId: uuid('source_id'),
    description: text('description').notNull(),
    qty: numeric('qty', { precision: 10, scale: 2 }).notNull().default('1'),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull().default('0'),
    // A percentage, not money — hence numeric(5,2), matching tax_rates.percent.
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
    lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'invoice_items_invoice_tenant_fkey',
      columns: [t.tenantId, t.invoiceId],
      foreignColumns: [invoices.tenantId, invoices.id],
    }).onDelete('cascade'),
    index('idx_invoice_items_invoice').on(t.invoiceId),
  ],
)

// One row per TENDER — a bill settled part-cash part-UPI is two rows against the
// same invoice (split payments). `amount > 0` is a CHECK in the migration.
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id').notNull(),
    method: paymentMethod('method').notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    status: paymentStatus('status').notNull().default('pending'),
    gateway: text('gateway'),
    gatewayOrderId: text('gateway_order_id'),
    gatewayPaymentId: text('gateway_payment_id'),
    gatewaySignature: text('gateway_signature'),
    collectedBy: uuid('collected_by').references(() => memberships.id, { onDelete: 'set null' }),

    // Tip (migration 0090, M18 #3) — collected alongside this ONE tender,
    // deliberately separate from `amount`: never counted toward the invoice
    // balance. tipRecipientMembershipId is nullable — an unattributed/pooled
    // tip is still valid, still traceable to the table via invoiceId.
    tipAmount: numeric('tip_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    tipRecipientMembershipId: uuid('tip_recipient_membership_id').references(() => memberships.id, {
      onDelete: 'set null',
    }),

    /**

     * Client-supplied retry token (migration 0030). A double-clicked or

     * retried submission carries the SAME key, so the second attempt

     * recognises itself and returns the first result instead of taking the

     * money again. Null on gateway paths, which are already idempotent

     * through gateway_payment_id.

     */

    idempotencyKey: text('idempotency_key'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },

  (t) => [
    // Target of the composite FK on refunds.

    unique('payments_tenant_id_key').on(t.tenantId, t.id),

    uniqueIndex('idx_payments_idempotency')
      .on(t.tenantId, t.idempotencyKey)

      .where(sql`${t.idempotencyKey} is not null`),
    foreignKey({
      name: 'payments_invoice_tenant_fkey',
      columns: [t.tenantId, t.invoiceId],
      foreignColumns: [invoices.tenantId, invoices.id],
    }).onDelete('cascade'),
    index('idx_payments_invoice').on(t.invoiceId),
    // AROS-51: one Razorpay payment may appear on at most one payments row, so
    // a deposit cannot be carried onto an invoice twice — by the webhook and by
    // invoice creation racing each other.
    uniqueIndex('idx_payments_gateway_payment')
      .on(t.gateway, t.gatewayPaymentId)
      .where(sql`${t.gatewayPaymentId} is not null`),
    index('idx_payments_tenant_gateway_payment')
      .on(t.tenantId, t.gatewayPaymentId)
      .where(sql`${t.gatewayPaymentId} is not null`),
  ],
)

// M30 #1 (0107): ledger of advance tenders — one row per tender, inserted once
// and only ever updated to stamp invoice_id when consumed,
// keyed to the booking (no invoice exists yet at collection time). A booking's
// advance is always SUM(amount), never cached. Supersedes bookings.advance_paid
// / advance_applied (kept in place, unread). `method in (cash,card,upi)` and
// `amount >= 0` are CHECKs in the migration.
export const advancePayments = pgTable(
  'advance_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    bookingId: uuid('booking_id').notNull(),
    method: text('method').notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    collectedBy: uuid('collected_by').references(() => memberships.id, { onDelete: 'set null' }),
    // Set once this tender is folded into a real invoice's payments row; null
    // = still unconsumed. Per row, replacing the booking-level advance_applied.
    invoiceId: uuid('invoice_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'advance_payments_booking_fk',
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete('cascade'),
    index('idx_advance_payments_booking').on(t.tenantId, t.bookingId),
  ],
)

// Append-only, owner/manager only — `arena_app` is granted select+insert alone,
// so there is no path that updates or deletes a refund record.
export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    paymentId: uuid('payment_id').notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    reason: text('reason'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'refunds_payment_tenant_fkey',
      columns: [t.tenantId, t.paymentId],
      foreignColumns: [payments.tenantId, payments.id],
    }).onDelete('cascade'),
    index('idx_refunds_payment').on(t.paymentId),
  ],
)

// The counter behind booking/invoice/KOT numbers. `period` scopes the run
// ('2026', '20260807', or '-' for never-resetting); an upsert on the primary key
// is what makes the increment atomic and the numbering gap-free per scope.
export const sequences = pgTable(
  'sequences',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'booking' | 'invoice' | 'kot' | 'order'>().notNull(),
    period: text('period').notNull(),
    value: integer('value').notNull().default(0),
  },
  (t) => [primaryKey({ name: 'sequences_pkey', columns: [t.tenantId, t.kind, t.period] })],
)

// Append-only trail of sensitive actions (refunds, voids, role changes). Only
// select + insert policies exist, and only those two are granted.
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Nullable so the entry survives the staff member leaving.
    actorMembershipId: uuid('actor_membership_id').references(() => memberships.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    before: jsonb('before').$type<Record<string, unknown>>(),
    after: jsonb('after').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_audit_log_tenant_created').on(t.tenantId, t.createdAt)],
)

// ── reporting (migration 0043) ───────────────────────────────────────────────
// The ONLY reporting object the app may read. `.existing()` because the view is
// authored in SQL — it carries a security_barrier and an auth_tenant_ids()
// predicate that Drizzle cannot express, exactly like the RLS policies on every
// table above; this declaration exists purely so report queries are typed.
//
// The materialized view behind it (public.mv_daily_revenue) is deliberately
// ABSENT from this file: arena_app has no SELECT on it, so any query Drizzle
// could build against it would fail. Read 0043_reporting.sql before changing
// either one.
//
// `day` is a plain date (mode 'string' → 'YYYY-MM-DD'), already resolved to the
// branch's local calendar day by the aggregate, so a report filters it as a
// date with no timezone conversion. The money columns are numeric and arrive as
// strings, like every other numeric in this schema.
export const vDailyRevenue = pgView('v_daily_revenue', {
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  day: date('day').notNull(),
  gross: numeric('gross', { precision: 14, scale: 2 }).notNull(),
  discount: numeric('discount', { precision: 14, scale: 2 }).notNull(),
  tax: numeric('tax', { precision: 14, scale: 2 }).notNull(),
  net: numeric('net', { precision: 14, scale: 2 }).notNull(),
  invoiceCount: integer('invoice_count').notNull(),
}).existing()

// ── report refresh log (migration 0050) ──────────────────────────────────────
// When each reporting materialized view was last rebuilt, so a report can state
// its own age rather than implying freshness it does not have. One global row
// per view — a refresh covers every tenant at once, so there is no tenant_id
// here and deliberately no RLS. Read-only to arena_app; the only writer is the
// SECURITY DEFINER refresh function.
export const reportRefreshLog = pgTable('report_refresh_log', {
  viewName: text('view_name').primaryKey(),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── expenses module (migration 0033) ─────────────────────────────────────────
// Settings-shaped catalogues plus the ledger that spends against them, the same
// read-all / manager-write split as the menu tables. `amount` is numeric, so it
// arrives as a STRING like every other money column in this schema.
export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Target of the composite (tenant_id, category_id) FK expenses carries.
    unique('expense_categories_tenant_id_key').on(t.tenantId, t.id),
    // One LIVE category per name per tenant; retired ones keep theirs for history.
    uniqueIndex('idx_expense_categories_active_name')
      .on(t.tenantId, sql`lower(btrim(${t.name}))`)
      .where(sql`${t.isActive}`),
    index('idx_expense_categories_tenant').on(t.tenantId, t.isActive),
  ],
)

export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Target of the composite (tenant_id, vendor_id) FK expenses carries.
    unique('vendors_tenant_id_key').on(t.tenantId, t.id),
    uniqueIndex('idx_vendors_active_name')
      .on(t.tenantId, sql`lower(btrim(${t.name}))`)
      .where(sql`${t.isActive}`),
    index('idx_vendors_tenant').on(t.tenantId, t.isActive),
  ],
)

/** Only 'monthly' today (AROS-109); an enum so adding 'weekly' is an ALTER TYPE. */
export const expenseCadence = pgEnum('expense_cadence', ['monthly'])

/**
 * Recurring expense templates (migration 0034). A template is not itself an
 * expense — the generation job turns each due period into an ordinary row in
 * `expenses`, tagged with recurringExpenseId + recurrencePeriod.
 */
export const recurringExpenses = pgTable(
  'recurring_expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').notNull(),
    // Nullable for the same reason expenses.vendorId is.
    vendorId: uuid('vendor_id'),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    cadence: expenseCadence('cadence').notNull().default('monthly'),
    dayOfMonth: smallint('day_of_month').notNull(),
    /** Concrete due DATE of the next period, already month-end adjusted. */
    nextRun: date('next_run').notNull(),
    note: text('note'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'recurring_expenses_category_tenant_fkey',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [expenseCategories.tenantId, expenseCategories.id],
    }),
    foreignKey({
      name: 'recurring_expenses_vendor_tenant_fkey',
      columns: [t.tenantId, t.vendorId],
      foreignColumns: [vendors.tenantId, vendors.id],
    }).onDelete('set null'),
    // Target of the composite (tenant_id, recurring_expense_id) FK on expenses.
    unique('recurring_expenses_tenant_id_key').on(t.tenantId, t.id),
    index('idx_recurring_expenses_due').on(t.nextRun).where(sql`${t.isActive}`),
    index('idx_recurring_expenses_tenant').on(t.tenantId, t.isActive),
  ],
)

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').notNull(),
    // Nullable: rent and salaries have no supplier to name.
    vendorId: uuid('vendor_id'),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    // A plain date, not an instant: the day is the tenant's, not a timezone's.
    spentOn: date('spent_on').notNull(),
    note: text('note'),
    receiptUrl: text('receipt_url'),
    // Provenance (migration 0034). Both null for a hand-entered expense; the
    // paired CHECK in SQL keeps them all-or-nothing.
    recurringExpenseId: uuid('recurring_expense_id'),
    /** The period this row represents, as that period's FIRST day. */
    recurrencePeriod: date('recurrence_period'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Composite FKs carry tenant_id INSIDE the key, so an expense can never
    // point at another tenant's category or vendor. No delete rule on the
    // category: deleting one that has been spent against must fail loudly.
    foreignKey({
      name: 'expenses_category_tenant_fkey',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [expenseCategories.tenantId, expenseCategories.id],
    }),
    foreignKey({
      name: 'expenses_vendor_tenant_fkey',
      columns: [t.tenantId, t.vendorId],
      foreignColumns: [vendors.tenantId, vendors.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'expenses_recurring_tenant_fkey',
      columns: [t.tenantId, t.recurringExpenseId],
      foreignColumns: [recurringExpenses.tenantId, recurringExpenses.id],
    }).onDelete('set null'),
    index('idx_expenses_tenant_spent_on').on(t.tenantId, t.spentOn.desc()),
    index('idx_expenses_category').on(t.tenantId, t.categoryId),
    index('idx_expenses_vendor').on(t.tenantId, t.vendorId),
    // THE duplicate guard: one generated expense per (template, period).
    // NULLs are distinct, so manual expenses are unconstrained.
    uniqueIndex('idx_expenses_recurrence_period').on(t.recurringExpenseId, t.recurrencePeriod),
    index('idx_expenses_recurring').on(t.tenantId, t.recurringExpenseId),
  ],
)

/**
 * Other income (migration 0182, M40). Non-sale money in: investment, interest,
 * refunds. NOT revenue — read only by the P&L statement. No category, vendor,
 * branch or author, matching `expenses` as it stands.
 */
export const income = pgTable(
  'income',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    // A plain date, not an instant: the day is the tenant's, not a timezone's.
    receivedOn: date('received_on').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_income_tenant_received_on').on(t.tenantId, t.receivedOn.desc())],
)

export const incomeRelations = relations(income, ({ one }) => ({
  tenant: one(tenants, { fields: [income.tenantId], references: [tenants.id] }),
}))

export const expenseCategoriesRelations =relations(expenseCategories, ({ one, many }) => ({
  tenant: one(tenants, { fields: [expenseCategories.tenantId], references: [tenants.id] }),
  expenses: many(expenses),
}))

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  tenant: one(tenants, { fields: [vendors.tenantId], references: [tenants.id] }),
  expenses: many(expenses),
}))

export const recurringExpensesRelations = relations(recurringExpenses, ({ one, many }) => ({
  tenant: one(tenants, { fields: [recurringExpenses.tenantId], references: [tenants.id] }),
  category: one(expenseCategories, {
    fields: [recurringExpenses.tenantId, recurringExpenses.categoryId],
    references: [expenseCategories.tenantId, expenseCategories.id],
  }),
  vendor: one(vendors, {
    fields: [recurringExpenses.tenantId, recurringExpenses.vendorId],
    references: [vendors.tenantId, vendors.id],
  }),
  generated: many(expenses),
}))

export const expensesRelations = relations(expenses, ({ one }) => ({
  tenant: one(tenants, { fields: [expenses.tenantId], references: [tenants.id] }),
  category: one(expenseCategories, {
    fields: [expenses.tenantId, expenses.categoryId],
    references: [expenseCategories.tenantId, expenseCategories.id],
  }),
  vendor: one(vendors, {
    fields: [expenses.tenantId, expenses.vendorId],
    references: [vendors.tenantId, vendors.id],
  }),
}))

// ── billing relations ────────────────────────────────────────────────────────
// Declared for the billing tables only; the `one()` sides carry their own
// fields/references, so no reverse declaration is needed on the older tables.
export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  tenant: one(tenants, { fields: [invoices.tenantId], references: [tenants.id] }),
  branch: one(branches, { fields: [invoices.branchId], references: [branches.id] }),
  booking: one(bookings, {
    fields: [invoices.tenantId, invoices.bookingId],
    references: [bookings.tenantId, bookings.id],
  }),
  customer: one(customers, {
    fields: [invoices.tenantId, invoices.customerId],
    references: [customers.tenantId, customers.id],
  }),
  promo: one(promoCodes, {
    fields: [invoices.tenantId, invoices.promoCodeId],
    references: [promoCodes.tenantId, promoCodes.id],
  }),
  items: many(invoiceItems),
  payments: many(payments),
}))

export const promoCodesRelations = relations(promoCodes, ({ one, many }) => ({
  tenant: one(tenants, { fields: [promoCodes.tenantId], references: [tenants.id] }),
  invoices: many(invoices),
}))

export const invoiceItemsRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoiceItems.tenantId, invoiceItems.invoiceId],
    references: [invoices.tenantId, invoices.id],
  }),
}))

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  invoice: one(invoices, {
    fields: [payments.tenantId, payments.invoiceId],
    references: [invoices.tenantId, invoices.id],
  }),
  branch: one(branches, { fields: [payments.branchId], references: [branches.id] }),
  collectedByMembership: one(memberships, {
    fields: [payments.collectedBy],
    references: [memberships.id],
  }),
  refunds: many(refunds),
}))

export const refundsRelations = relations(refunds, ({ one }) => ({
  payment: one(payments, {
    fields: [refunds.tenantId, refunds.paymentId],
    references: [payments.tenantId, payments.id],
  }),
  createdByMembership: one(memberships, {
    fields: [refunds.createdBy],
    references: [memberships.id],
  }),
}))

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  tenant: one(tenants, { fields: [auditLog.tenantId], references: [tenants.id] }),
  actor: one(memberships, {
    fields: [auditLog.actorMembershipId],
    references: [memberships.id],
  }),
}))

export const sequencesRelations = relations(sequences, ({ one }) => ({
  tenant: one(tenants, { fields: [sequences.tenantId], references: [tenants.id] }),
}))

// ── website builder (migration 0051, M13/AROS-A) ─────────────────────────────
export const websiteSectionType = pgEnum('website_section_type', [
  'text',
  'image',
  'image_text',
  'video',
  'video_text',
  'resources',
  'menu',
  'hours',
  'map',
  // 'events' (migration 0126) — the M15 upcoming-events section.
  'events',
])

/** Draft content — the future editor (AROS-C/D) mutates these rows directly. */
export const websiteSections = pgTable(
  'website_sections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    type: websiteSectionType('type').notNull(),
    heading: text('heading'),
    // Real per-type shape is enforced by zod at the action boundary
    // (lib/website/types.ts), not here — it depends on `type`.
    content: jsonb('content').$type<Record<string, unknown>>().notNull().default({}),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_website_sections_tenant').on(t.tenantId, t.position)],
)

/** Draft branding (logo/accent/hero) — one row per tenant; consumed by AROS-F. */
export const websiteSettings = pgTable('website_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  logoUrl: text('logo_url'),
  accentColor: text('accent_color'),
  heroImageUrl: text('hero_image_url'),
  heroHeading: text('hero_heading'),
  heroSubheading: text('hero_subheading'),
  heroCtaText: text('hero_cta_text'),
  heroCtaUrl: text('hero_cta_url'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Publish state — the only one of the three tables the public homepage ever
 * reads. `publishedSnapshot` is null until the first publish (AROS-E) and is
 * validated app-side (lib/website/types.ts) on every read.
 */
export const websitePages = pgTable('website_pages', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  publishedSnapshot: jsonb('published_snapshot').$type<Record<string, unknown>>(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
})

// ── platform plans, entitlements & tenant subscriptions (M16, 0079) ──────────
// The only tables in this file with NO tenant_id: one catalogue for the whole
// platform, authored by the operator. `plans` here is what a BUSINESS pays
// Arena OS — not to be confused with `membershipPlans` above, which is a
// venue's own customer-facing product catalogue.

export const billingPeriod = pgEnum('billing_period', ['monthly', 'annual'])
export const tenantSubscriptionStatus = pgEnum('tenant_subscription_status', [
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired',
])

export const plans = pgTable(
  'plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    monthlyPrice: numeric('monthly_price', { precision: 10, scale: 2 }).notNull().default('0'),
    annualPrice: numeric('annual_price', { precision: 10, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('INR'),
    active: boolean('active').notNull().default(true),
    /** Stable lowercase identifier (migration 0191). Never shown as a label. */
    code: text('code'),
    description: text('description'),
    /**
     * Position on the cumulative ladder (migration 0191). A tenant on tier N
     * receives the entitlements of every plan with tier <= N. NULL = off the
     * ladder: inherits nothing, is inherited by nothing.
     */
    tier: integer('tier'),
    trialDays: integer('trial_days').notNull().default(0),
    isPopular: boolean('is_popular').notNull().default(false),
    /** Human-readable card bullets (migration 0192). Descriptive only — never read to authorise. */
    /** Action button on the plan card (migration 0194). Navigational only. */
    /** Heading above the card points (migration 0195). Null = automatic "Everything in X, plus". */
    ctaLabel: text('cta_label'),
    ctaUrl: text('cta_url'),
    /** Display order on pricing pages; independent of `tier`. */
    sortOrder: integer('sort_order').notNull().default(0),
    /**
     * The gateway these plan references belong to (migration 0080) — the
     * PLATFORM's own account, never a tenant's. 'razorpay' today.
     */
    gateway: text('gateway'),
    /**
     * Razorpay Subscription plan ids (`plan_…`), one per billing period,
     * because monthly_price and annual_price are two different prices and
     * Razorpay models a recurring price as a plan object carrying its own
     * amount. Stored explicitly rather than derived: subscribe.ts reads the
     * column matching the requested period and refuses when it is null, with
     * no fallback to the other one.
     */
    gatewayMonthlyPlanId: text('gateway_monthly_plan_id'),
    gatewayAnnualPlanId: text('gateway_annual_plan_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Unique across the WHOLE catalogue, not just live plans — subscriptions
    // point at a plan for years, so a name is never reused.
    uniqueIndex('idx_plans_name').on(sql`lower(btrim(${t.name}))`),
    index('idx_plans_active').on(t.active),
    // No Razorpay plan may back two Arena OS plans, or a charge could not be
    // attributed. Per-column; the cross-column case is checked in the action.
    uniqueIndex('idx_plans_gateway_monthly')
      .on(t.gateway, t.gatewayMonthlyPlanId)
      .where(sql`${t.gatewayMonthlyPlanId} is not null`),
    uniqueIndex('idx_plans_gateway_annual')
      .on(t.gateway, t.gatewayAnnualPlanId)
      .where(sql`${t.gatewayAnnualPlanId} is not null`),
  ],
)

export const planEntitlements = pgTable(
  'plan_entitlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    /** Dotted lowercase key, e.g. `max_branches` or `module.payroll`. */
    key: text('key').notNull(),
    /**
     * A JSON SCALAR — number, boolean, string or null — enforced by a check in
     * 0079 so every reader's contract stays flat.
     */
    value: jsonb('value').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('plan_entitlements_plan_key_key').on(t.planId, t.key)],
)

/**
 * Module keys every LIVE subscription receives regardless of plan (migration
 * 0191). Boolean-only: presence of the row means "granted".
 */
export const universalEntitlements = pgTable('universal_entitlements', {
  key: text('key').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Optional add-on packs shown under the pricing cards (migration 0196).
 * Display only — nothing reads these to authorise or price anything.
 */
export const planAddons = pgTable('plan_addons', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** "What's included" line. */
  description: text('description'),
  monthlyPrice: numeric('monthly_price', { precision: 10, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('INR'),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Plans that bundle an add-on pack at no extra cost (migration 0196). */
export const planAddonInclusions = pgTable(
  'plan_addon_inclusions',
  {
    addonId: uuid('addon_id')
      .notNull()
      .references(() => planAddons.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.addonId, t.planId] })],
)

/**
 * How the public pricing comparison is organised (migration 0206): a category
 * heading, and the feature rows under it. Display only — a row names an
 * entitlement key but never creates, renames or alters one, and nothing reads
 * these tables to authorise anything.
 */
export const planDisplayGroups = pgTable('plan_display_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const planDisplayItems = pgTable('plan_display_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id')
    .notNull()
    .references(() => planDisplayGroups.id, { onDelete: 'cascade' }),
  /** The registry feature key shown. Not a foreign key: keys live in code. */
  featureKey: text('feature_key').notNull(),
  /** Null = the feature's own name. */
  label: text('label'),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Custom text for a feature row under one plan in the pricing comparison
 * (migration 0209). Display only, and only ever shown for a plan that really
 * includes the feature.
 */
export const planDisplayItemTexts = pgTable(
  'plan_display_item_texts',
  {
    itemId: uuid('item_id')
      .notNull()
      .references(() => planDisplayItems.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.planId] })],
)

export const tenantSubscriptions = pgTable(
  'tenant_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // restrict: retiring a plan someone pays for must fail loudly.
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
    billingPeriod: billingPeriod('billing_period').notNull().default('monthly'),
    status: tenantSubscriptionStatus('status').notNull().default('trialing'),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true })
      .notNull()
      .defaultNow(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    /**
     * Null for an admin-assigned plan. Filled in by the Razorpay Subscriptions
     * flow (migration 0080): gateway = 'razorpay' on the PLATFORM's account.
     */
    gateway: text('gateway'),
    gatewaySubscriptionId: text('gateway_subscription_id'),
    /** Razorpay customer (`cust_…`), reused across this tenant's subscriptions. */
    gatewayCustomerId: text('gateway_customer_id'),
    /**
     * A cancellation requested but not yet effective (Razorpay
     * cancel_at_cycle_end). NOT `cancelled_at`, which the 0079 CHECK ties to
     * status = 'cancelled'; the webhook remains the source of truth for the
     * final provider state.
     */
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    /** Last Razorpay payment applied. Reconciliation only — never a ledger. */
    gatewayLastPaymentId: text('gateway_last_payment_id'),
    /**
     * Whether `currentPeriodStart/End` came from the PROVIDER (migration 0084).
     *
     * False while they are the placeholder subscribeTenantToPlan() seeds from
     * the tenant's remaining runway; true once a verified webhook has set them
     * from Razorpay's own `current_start`/`current_end`.
     *
     * lib/platform/billing/lifecycle.ts reads it to decide whether the
     * never-move-backwards rule applies: a placeholder is replaced wholesale in
     * either direction, a provider period is only ever extended.
     */
    periodFromGateway: boolean('period_from_gateway').notNull().default(false),
    /**
     * ── the dunning clocks (migration 0082) ─────────────────────────────────
     *
     * `pastDueSince` is when this subscription entered past_due, and the grace
     * deadline is measured from it — NOT from `currentPeriodEnd`, which a
     * failed renewal leaves in the past because Razorpay does not extend a
     * period it could not charge for. Cleared when a payment clears.
     *
     * `suspendedAt` is when the account was suspended for non-payment; the
     * cancellation deadline is measured from it. Also cleared on recovery, so a
     * business that pays carries no stale deadline.
     *
     * The durations live in lib/platform/billing/dunning-policy.ts, once.
     */
    pastDueSince: timestamp('past_due_since', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    /** What the gateway said. Diagnostics and owner-facing copy; nothing branches on it. */
    lastPaymentFailureAt: timestamp('last_payment_failure_at', { withTimezone: true }),
    lastPaymentFailureReason: text('last_payment_failure_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // At most one live subscription per tenant; old rows stay for history.
    uniqueIndex('idx_tenant_subscriptions_one_live')
      .on(t.tenantId)
      .where(sql`status in ('trialing','active','past_due')`),
    index('idx_tenant_subscriptions_tenant').on(t.tenantId, t.currentPeriodStart.desc()),
    index('idx_tenant_subscriptions_plan').on(t.planId),
    index('idx_tenant_subscriptions_period_end').on(t.status, t.currentPeriodEnd),
    uniqueIndex('idx_tenant_subscriptions_gateway_ref')
      .on(t.gateway, t.gatewaySubscriptionId)
      .where(sql`gateway_subscription_id is not null`),
    index('idx_tenant_subscriptions_gateway_customer')
      .on(t.gateway, t.gatewayCustomerId)
      .where(sql`gateway_customer_id is not null`),
    // The dunning processor's only scan. Partial: a healthy subscription
    // carries no clock, and a job with nothing to do should touch nothing.
    index('idx_tenant_subscriptions_dunning')
      .on(t.pastDueSince)
      .where(sql`past_due_since is not null`),
  ],
)

// ── dunning notices (migration 0082) ─────────────────────────────────────────
//
// One row per reminder ACTUALLY SENT during an arrears episode. NOT a
// notification framework — this project has no email or SMS provider, and this
// table does not pretend otherwise. Its whole job is the unique index below,
// which is what stops an hourly scheduled job from sending the same warning
// twenty-four times a day. Delivery is one injectable function in
// lib/platform/billing/dunning-notify.ts.
//
// Owner-read-only (`auth_role_in(tenant_id) = 'owner'`, the same rule
// platformInvoices uses); written only on the owner connection.
export const platformDunningNotices = pgTable(
  'platform_dunning_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // restrict: the record of what a business was warned about must not vanish
    // under it. Historical billing data is never deleted.
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => tenantSubscriptions.id, { onDelete: 'restrict' }),
    /**
     * THE EPISODE KEY — the `past_due_since` that anchored this dunning run.
     * Within one episode each stage is sent once; a business that recovers and
     * fails again months later gets a fresh anchor, so it is warned again
     * rather than silenced forever by a notice it received once.
     */
    dunningCycle: timestamp('dunning_cycle', { withTimezone: true }).notNull(),
    /** 'payment_failed' | 'grace_reminder' | 'final_warning' | 'suspended' | 'cancelled' */
    stage: text('stage').notNull(),
    /** 'log' today. 'email'/'sms' the day a provider is wired in — no schema change. */
    channel: text('channel').notNull().default('log'),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // THE idempotency guarantee. An index, not an application-level check:
    // two concurrent runs racing on one subscription cannot both win.
    uniqueIndex('idx_platform_dunning_notices_once').on(
      t.subscriptionId,
      t.dunningCycle,
      t.stage,
    ),
    index('idx_platform_dunning_notices_tenant').on(t.tenantId, t.sentAt.desc()),
  ],
)

// ── the PLATFORM's own Razorpay account (migration 0080) ─────────────────────
//
// A SINGLETON, and not to be confused with `paymentSettings` above:
//
//   paymentSettings           → a TENANT's own Razorpay keys. Collects booking
//                               deposits from that venue's CUSTOMERS.
//   platformPaymentSettings   → ARENA OS's Razorpay keys. Charges the
//                               BUSINESSES their Arena OS subscription.
//
// The secrets are AES-256-GCM ciphertext sealed with the fixed AAD
// 'platform:razorpay' (not a tenant id), so the two accounts' ciphertexts can
// never be swapped. `arena_app` has NO grants on this table at all — the only
// reader is lib/platform/billing/credentials.ts on the owner connection.
export const platformPaymentSettings = pgTable('platform_payment_settings', {
  /** Always true. The primary key admits exactly one row. */
  id: boolean('id').primaryKey().default(true),
  /** Publishable — shows WHICH account is configured (rzp_test_… / rzp_live_…). */
  razorpayKeyId: text('razorpay_key_id'),
  razorpayKeySecretEncrypted: text('razorpay_key_secret_encrypted'),
  razorpayWebhookSecretEncrypted: text('razorpay_webhook_secret_encrypted'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── platform invoices: Arena OS → the business (migration 0081) ──────────────
//
// NOT `invoices` above, which is a VENUE billing ITS CUSTOMER under the venue's
// own GSTIN and its own `sequences` counter. This is ARENA OS billing THE VENUE
// under Arena OS's GSTIN and `platformSequences`. Opposite direction, different
// supplier, deliberately different table — a subscription fee must never land
// in a tenant's own revenue reports.
//
// Money is numeric(10,2) rupees and GST-INCLUSIVE: 0080's subscribe path
// requires the Razorpay plan amount to equal the catalogue price exactly, so
// the captured rupees ARE the price and the tax is back-computed out of them.
// See lib/platform/billing/gst.ts.

/** Arena OS's own letterhead. Singleton; snapshotted onto every invoice. */
export const platformBillingSettings = pgTable('platform_billing_settings', {
  /** Always true. The primary key admits exactly one row. */
  id: boolean('id').primaryKey().default(true),
  sellerLegalName: text('seller_legal_name'),
  sellerGstin: text('seller_gstin'),
  sellerAddress: text('seller_address'),
  /** GST state code (01–38, 97). Decides CGST+SGST vs IGST. */
  sellerStateCode: text('seller_state_code'),
  /** Rate applied to a SaaS subscription. Every invoice snapshots the rate used. */
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('18.00'),
  invoicePrefix: text('invoice_prefix').notNull().default('AOS'),
  creditNotePrefix: text('credit_note_prefix').notNull().default('AOC'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Supplier-side invoice numbering. The same (kind, period) → value bump idiom
 * as `sequences` (0018) minus tenant_id, because GST numbering belongs to the
 * SUPPLIER and Arena OS is the supplier.
 */
export const platformSequences = pgTable(
  'platform_sequences',
  {
    /** 'invoice' | 'credit_note' */
    kind: text('kind').notNull(),
    /** Indian financial year, e.g. '2026-27'. Numbering restarts on 1 April. */
    period: text('period').notNull(),
    value: integer('value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.kind, t.period] })],
)

export const platformInvoiceKind = pgEnum('platform_invoice_kind', [
  'subscription',
  'credit_note',
])

export const platformInvoices = pgTable(
  'platform_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // restrict: a subscription or plan an invoice references must not be
    // deletable out from under it.
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => tenantSubscriptions.id, { onDelete: 'restrict' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
    kind: platformInvoiceKind('kind').notNull().default('subscription'),

    invoiceNumber: text('invoice_number').notNull(),
    invoiceDate: date('invoice_date').notNull(),
    /** The financial year the number was drawn from. */
    period: text('period').notNull(),

    /** Taken from Razorpay's own current_start/current_end — absolute, so a replay recomputes the same period. */
    billingPeriodStart: timestamp('billing_period_start', { withTimezone: true }).notNull(),
    billingPeriodEnd: timestamp('billing_period_end', { withTimezone: true }).notNull(),
    billingPeriodType: billingPeriod('billing_period_type').notNull(),

    // ── snapshots, so an old invoice never changes ─────────────────────────
    planName: text('plan_name').notNull(),
    planPrice: numeric('plan_price', { precision: 10, scale: 2 }).notNull(),
    sellerLegalName: text('seller_legal_name').notNull(),
    sellerGstin: text('seller_gstin'),
    sellerAddress: text('seller_address'),
    sellerStateCode: text('seller_state_code'),
    buyerLegalName: text('buyer_legal_name').notNull(),
    buyerGstin: text('buyer_gstin'),
    buyerAddress: text('buyer_address'),
    buyerStateCode: text('buyer_state_code'),
    placeOfSupply: text('place_of_supply'),

    // ── money (GST-inclusive) ─────────────────────────────────────────────
    // total = taxable_value + tax_total = subtotal - adjustment, all enforced
    // by CHECK constraints in 0081 so a rounding bug fails the INSERT.
    subtotal: numeric('subtotal', { precision: 10, scale: 2 }).notNull(),
    /** A gross proration credit applied to this bill. Never exceeds subtotal. */
    adjustment: numeric('adjustment', { precision: 10, scale: 2 }).notNull().default('0'),
    taxableValue: numeric('taxable_value', { precision: 10, scale: 2 }).notNull(),
    gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull(),
    cgst: numeric('cgst', { precision: 10, scale: 2 }).notNull().default('0'),
    sgst: numeric('sgst', { precision: 10, scale: 2 }).notNull().default('0'),
    igst: numeric('igst', { precision: 10, scale: 2 }).notNull().default('0'),
    taxTotal: numeric('tax_total', { precision: 10, scale: 2 }).notNull().default('0'),
    total: numeric('total', { precision: 10, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),

    /** `public.invoice_status` (0018) reused — one status vocabulary, not two. */
    status: invoiceStatus('status').notNull().default('issued'),

    // ── reconciliation ────────────────────────────────────────────────────
    gateway: text('gateway'),
    gatewayPaymentId: text('gateway_payment_id'),
    gatewaySubscriptionId: text('gateway_subscription_id'),
    gatewayInvoiceId: text('gateway_invoice_id'),
    gatewayEventId: text('gateway_event_id'),
    /** A stored document, when one exists. Null today — see 0081 for why. */
    documentUrl: text('document_url'),
    notes: text('notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('platform_invoices_number_key').on(t.invoiceNumber),
    // THE money idempotency rule: one Razorpay payment bills exactly once,
    // enforced by Postgres rather than by an application existence check.
    uniqueIndex('idx_platform_invoices_gateway_payment')
      .on(t.gateway, t.gatewayPaymentId)
      .where(sql`${t.gatewayPaymentId} is not null`),
    index('idx_platform_invoices_tenant').on(
      t.tenantId,
      t.invoiceDate.desc(),
      t.createdAt.desc(),
    ),
    index('idx_platform_invoices_subscription').on(t.subscriptionId, t.createdAt.desc()),
  ],
)

// ── platform refunds (migration 0083) ────────────────────────────────────────
//
// ARENA OS refunding a BUSINESS part or all of a subscription charge.
//
// NOT `refunds` above, which is a VENUE refunding its own customer and is
// foreign-keyed to `payments` — a table a platform subscription charge never
// appears in. And NOT a credit note: `platform_invoices_credit_note_unpaid`
// (0081) CHECKs that a credit note carries no gateway payment, precisely so the
// "credit against a future bill" case can never be confused with money that
// actually left the account.
//
// Nothing sums these into a stored balance. "How much of this invoice has come
// back?" is answered by summing the rows under the invoice's row lock at the
// moment it matters — the same discipline lib/billing/refunds.ts follows.
//
// Owner-read-only (`auth_role_in(tenant_id) = 'owner'`); written only on the
// owner connection by a platform admin, and settled only by the platform
// webhook.
export const platformRefunds = pgTable(
  'platform_refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Copied from the LOCKED invoice row, never from a caller. */
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // restrict: the bill a refund reverses must not vanish under it.
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => platformInvoices.id, { onDelete: 'restrict' }),
    gateway: text('gateway').notNull().default('razorpay'),
    /** Copied from the invoice, so a refund can only target the payment it recorded. */
    gatewayPaymentId: text('gateway_payment_id').notNull(),
    /** Razorpay's own `rfnd_…`. Null while pending, or if it was refused. */
    gatewayRefundId: text('gateway_refund_id'),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    reason: text('reason').notNull(),
    /**
     * 'pending' | 'processed' | 'failed'. The GATEWAY is authoritative: only a
     * signature-verified refund.processed / refund.failed webhook moves this
     * out of 'pending', never the browser round-trip that started it.
     */
    status: text('status').notNull().default('pending'),
    /**
     * The PLATFORM ADMIN who did it — a global `users` identity, not a
     * membership, which is why `audit_log.actor_membership_id` is null for
     * these actions and the admin is named in the entry's `after` payload.
     */
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** The retry token, same idiom as payments.idempotencyKey (0040). */
    requestKey: text('request_key'),
    /**
     * When the gateway confirmed the money left (migration 0085). Set ONCE, at
     * the moment `status` becomes 'processed'; null while pending and forever
     * for a failed refund.
     *
     * The revenue series buckets refunds on this, not on `createdAt` (which is
     * when the refund was RESERVED, potentially a reporting period earlier) and
     * not on `updatedAt` (which moves on every write). See 0085.
     */
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One refund per request — what stops a double-clicked button becoming two
    // refunds within the invoice's cap.
    uniqueIndex('idx_platform_refunds_request')
      .on(t.tenantId, t.requestKey)
      .where(sql`request_key is not null`),
    // One row per gateway refund — what keeps a redelivered webhook from
    // double-counting money that came back once.
    uniqueIndex('idx_platform_refunds_gateway_ref')
      .on(t.gateway, t.gatewayRefundId)
      .where(sql`gateway_refund_id is not null`),
    index('idx_platform_refunds_invoice').on(t.invoiceId, t.createdAt.desc()),
    index('idx_platform_refunds_tenant').on(t.tenantId, t.createdAt.desc()),
  ],
)

export const platformRefundsRelations = relations(platformRefunds, ({ one }) => ({
  tenant: one(tenants, { fields: [platformRefunds.tenantId], references: [tenants.id] }),
  invoice: one(platformInvoices, {
    fields: [platformRefunds.invoiceId],
    references: [platformInvoices.id],
  }),
}))

export const platformInvoicesRelations = relations(platformInvoices, ({ one }) => ({
  tenant: one(tenants, { fields: [platformInvoices.tenantId], references: [tenants.id] }),
  subscription: one(tenantSubscriptions, {
    fields: [platformInvoices.subscriptionId],
    references: [tenantSubscriptions.id],
  }),
  plan: one(plans, { fields: [platformInvoices.planId], references: [plans.id] }),
}))

export const plansRelations = relations(plans, ({ many }) => ({
  entitlements: many(planEntitlements),
  subscriptions: many(tenantSubscriptions),
}))

export const planEntitlementsRelations = relations(planEntitlements, ({ one }) => ({
  plan: one(plans, { fields: [planEntitlements.planId], references: [plans.id] }),
}))

export const tenantSubscriptionsRelations = relations(tenantSubscriptions, ({ one }) => ({
  tenant: one(tenants, { fields: [tenantSubscriptions.tenantId], references: [tenants.id] }),
  plan: one(plans, { fields: [tenantSubscriptions.planId], references: [plans.id] }),
}))

// ── booking settings (migration 0123, M37 #1) ────────────────────────────────
// Venue-wide advance-booking window. One row per tenant; a tenant with no row
// behaves as DEFAULT_MAX_ADVANCE_DAYS (lib/booking/settings.ts).
export const bookingSettings = pgTable('booking_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  /** Bookable dates are today … today + N − 1 in the tenant timezone. */
  maxAdvanceDays: integer('max_advance_days').notNull().default(7),
  /** Grid step for bookable start times / durations, minutes (0162). */
  slotStepMinutes: integer('slot_step_minutes').notNull().default(30),
  /** Auto-close an open-tab walk-in after this many minutes (0167). Null = off. */
  walkinAutoCloseMinutes: integer('walkin_auto_close_minutes'),
  /** Also auto-close an open-tab walk-in at the branch's closing time (0168). */
  walkinAutoCloseAtClosing: boolean('walkin_auto_close_at_closing').notNull().default(false),
  /** Last time the auto-close rules changed (0181): only tabs started at/after it are auto-closed. */
  walkinAutoCloseEnabledAt: timestamp('walkin_auto_close_enabled_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
})

// M40 (0183): the P&L opening-balance reference. One row per tenant; no row or a
// null balance = not set. A snapshot, never part of Net Profit.
export const financialSettings = pgTable('financial_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  openingBalance: numeric('opening_balance', { precision: 12, scale: 2 }),
  openingBalanceAsOf: date('opening_balance_as_of'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
})

// M20 (0150): table-reservation settings. One row per tenant; a tenant with no
// row behaves as disabled with the defaults below (lib/reservations/settings.ts).
export const reservationSettings = pgTable('reservation_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  defaultDurationMinutes: integer('default_duration_minutes').notNull().default(90),
  noShowGraceMinutes: integer('no_show_grace_minutes').notNull().default(15),
  walkinBufferMinutes: integer('walkin_buffer_minutes').notNull().default(45),
  publicEnabled: boolean('public_enabled').notNull().default(false),
  maxPartySize: integer('max_party_size').notNull().default(12),
  /** M20 (0151): walk-in waitlist switch. */
  waitlistEnabled: boolean('waitlist_enabled').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
})

// M20 (0151): walk-in waitlist. status: waiting | notified | seated | left.
export const waitlistEntries = pgTable(
  'waitlist_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone'),
    partySize: integer('party_size').notNull(),
    quotedWaitMinutes: integer('quoted_wait_minutes'),
    notes: text('notes'),
    status: text('status').notNull().default('waiting'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    seatedAt: timestamp('seated_at', { withTimezone: true }),
    leftAt: timestamp('left_at', { withTimezone: true }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
  },
  (t) => [index('idx_waitlist_active').on(t.tenantId, t.branchId, t.createdAt)],
)

// M20 (0152): floor sections (Main dining, Patio, Bar). A server may be
// assigned to a whole section; a table-level assignment overrides it.
export const floorSections = pgTable(
  'floor_sections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    assignedServerId: uuid('assigned_server_id').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('floor_sections_branch_name_key').on(t.branchId, t.name),
    index('idx_floor_sections_branch').on(t.tenantId, t.branchId, t.sortOrder),
  ],
)

// M10 (0153): inventory. stock_movements is the append-only ledger; `quantity`
// on stock_items is kept equal to its sum by a trigger (arena_app cannot write it).
export const stockItems = pgTable(
  'stock_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    unit: text('unit').notNull().default('unit'),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull().default('0'),
    reorderLevel: numeric('reorder_level', { precision: 14, scale: 3 }).notNull().default('0'),
    /** M20 (0155): current cost of one unit; null = not costed. */
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('stock_items_tenant_id_key').on(t.tenantId, t.id),
    unique('stock_items_branch_name_key').on(t.branchId, t.name),
    index('idx_stock_items_branch').on(t.tenantId, t.branchId),
  ],
)

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    stockItemId: uuid('stock_item_id').notNull(),
    delta: numeric('delta', { precision: 14, scale: 3 }).notNull(),
    reason: text('reason'),
    /** opening | purchase | adjustment | wastage | order */
    sourceType: text('source_type').notNull().default('adjustment'),
    sourceId: uuid('source_id'),
    /** 0174: the item's unit cost when an 'order' movement was written (null = not costed / pre-0174). */
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_stock_movements_item').on(t.tenantId, t.stockItemId, t.createdAt)],
)

// 0174: per order line, what one portion consumed when it was deducted (frozen).
export const orderItemStockUsage = pgTable(
  'order_item_stock_usage',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id').notNull(),
    stockItemId: uuid('stock_item_id').notNull(),
    perPortion: numeric('per_portion', { precision: 14, scale: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.orderItemId, t.stockItemId] })],
)

// M10 (0154): optional recipe — one portion of a menu item consumes `quantity` of a stock item.
export const menuItemIngredients = pgTable(
  'menu_item_ingredients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id').notNull(),
    stockItemId: uuid('stock_item_id').notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('menu_item_ingredients_item_stock_key').on(t.menuItemId, t.stockItemId)],
)

// M20 (0155): optional recipe on a modifier option ("Extra cheese" uses 0.03 kg of Cheese).
export const modifierOptionIngredients = pgTable(
  'modifier_option_ingredients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    optionId: uuid('option_id').notNull(),
    stockItemId: uuid('stock_item_id').notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('modifier_option_ingredients_key').on(t.optionId, t.stockItemId)],
)

// M20 (0156): tips. tip_settings = the tenant's rules; tip_periods = a closed
// month's frozen rules + totals; tip_payouts = the per-person ledger payroll pays.
export const tipSettings = pgTable('tip_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  mode: text('mode').$type<'direct' | 'pooled'>().notNull().default('direct'),
  tipOutPct: numeric('tip_out_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  poolRoles: text('pool_roles').array().notNull().default(sql`array['floor_staff']`),
  tipOutRoles: text('tip_out_roles').array().notNull().default(sql`array[]::text[]`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => memberships.id, { onDelete: 'set null' }),
})

export const tipPeriods = pgTable(
  'tip_periods',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    period: text('period').notNull(),
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull(),
    totalTips: numeric('total_tips', { precision: 12, scale: 2 }).notNull(),
    distributed: numeric('distributed', { precision: 12, scale: 2 }).notNull(),
    undistributed: numeric('undistributed', { precision: 12, scale: 2 }).notNull().default('0'),
    finalizedBy: uuid('finalized_by').references(() => memberships.id, { onDelete: 'set null' }),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.period] })],
)

export const tipPayouts = pgTable(
  'tip_payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    period: text('period').notNull(),
    membershipId: uuid('membership_id').notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    breakdown: jsonb('breakdown').$type<Record<string, number>>().notNull().default({}),
    status: text('status').$type<'pending' | 'paid'>().notNull().default('pending'),
    payslipId: uuid('payslip_id').references(() => payslips.id, { onDelete: 'set null' }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('tip_payouts_period_member_key').on(t.tenantId, t.period, t.membershipId)],
)

// ── events (migration 0124) ──────────────────────────────────────────────────
// M15 tournaments & events. One table for all five kinds; `type` carries the
// meaning and `tournamentFormat` is constrained to tournaments in the database.
export const eventType = pgEnum('event_type', ['tournament', 'class', 'meetup', 'watch_party', 'party'])
export const tournamentFormat = pgEnum('tournament_format', [
  'single_elim',
  'double_elim',
  'round_robin',
  'points',
])
// Does one person enter, or one team? (migration 0127) — the question neither
// `type` nor `tournamentFormat` answers.
export const eventRegistrationMode = pgEnum('event_registration_mode', ['solo', 'team'])
export const eventStatus = pgEnum('event_status', [
  'draft',
  'published',
  'registration_open',
  'full',
  'in_progress',
  'completed',
  'cancelled',
])

/** What an event reserves. See migration 0130. */
export const eventResourceScope = pgEnum('event_resource_scope', ['none', 'branch', 'specific'])

export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Tenant-safe composite FK in SQL — (tenant_id, branch_id) references
    // branches(tenant_id, id), so an event can never point at another tenant's
    // branch. Drizzle models the column; the constraint lives in 0124.
    branchId: uuid('branch_id').notNull(),
    title: text('title').notNull(),
    type: eventType('type').notNull(),
    description: text('description'),
    // Public URL from lib/storage/s3.ts uploadImage().
    bannerUrl: text('banner_url'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    // NULL = unlimited.
    capacity: integer('capacity'),
    entryFee: numeric('entry_fee', { precision: 10, scale: 2 }).notNull().default('0'),
    tournamentFormat: tournamentFormat('tournament_format'),
    // Solo vs team entry (migration 0127). `teamSize` is players per team and
    // is NULL exactly when the mode is 'solo' — the events_team_size CHECK.
    registrationMode: eventRegistrationMode('registration_mode').notNull().default('solo'),
    teamSize: integer('team_size'),
    status: eventStatus('status').notNull().default('draft'),
    /**
     * What the event reserves (M15 #4, migration 0130). 'none' by default, so
     * every event written before 0130 keeps behaving exactly as it did.
     * 'branch' blocks every bookable resource in the branch; 'specific' blocks
     * the stations listed in `eventResources`.
     */
    resourceScope: eventResourceScope('resource_scope').notNull().default('none'),
    /**
     * Which recurring series produced this occurrence, and for which LOCAL date
     * (M15 #8, migration 0136). Both null for a hand-created event. The unique
     * index on the pair is what makes generation idempotent.
     */
    seriesId: uuid('series_id'),
    occurrencePeriod: date('occurrence_period'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_events_tenant_starts').on(t.tenantId, t.startsAt),
    index('idx_events_branch').on(t.branchId),
  ],
)

// ── recurring event series (migration 0136, M15 #8) ─────────────────────────
// A TEMPLATE. scripts/run-recurring-events.ts copies its snapshot fields onto
// ordinary `events` rows, so a generated occurrence works with registration,
// check-in, resource blocking, brackets and the public pages with no special
// case anywhere. Editing a series never alters an occurrence already generated.
export const eventCadence = pgEnum('event_cadence', ['weekly', 'monthly'])

export const eventSeries = pgTable(
  'event_series',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Tenant-safe composite FK to branches(tenant_id, id) lives in 0136.
    branchId: uuid('branch_id').notNull(),
    cadence: eventCadence('cadence').notNull(),
    /** 0 = Sunday … 6 = Saturday, matching EXTRACT(dow). Null for monthly. */
    weekday: integer('weekday'),
    /** 1–31, clamped to the month's last day by the job. Null for weekly. */
    dayOfMonth: integer('day_of_month'),
    /** Local wall-clock start in the TENANT's timezone — survives DST. */
    startTime: time('start_time').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    nextRun: date('next_run').notNull(),
    /** Generation stops after this local date. Null = indefinite. */
    untilDate: date('until_date'),
    isActive: boolean('is_active').notNull().default(true),
    /**
     * What each generated occurrence RESERVES (migration 0139). Copied onto
     * the occurrence, which then materialises booking_slots through the same
     * syncEventBlocks() a hand-created event uses — one implementation of
     * "what does this event hold", not a second one in the job.
     *
     * 'none' or 'branch' only, CHECK-enforced: 'specific' names individual
     * stations and a template has nowhere to keep that list.
     */
    resourceScope: eventResourceScope('resource_scope').notNull().default('none'),
    // ── the snapshot copied onto each occurrence ──────────────────────────
    title: text('title').notNull(),
    type: eventType('type').notNull(),
    description: text('description'),
    bannerUrl: text('banner_url'),
    capacity: integer('capacity'),
    entryFee: numeric('entry_fee', { precision: 10, scale: 2 }).notNull().default('0'),
    tournamentFormat: tournamentFormat('tournament_format'),
    registrationMode: eventRegistrationMode('registration_mode').notNull().default('solo'),
    teamSize: integer('team_size'),
    createdBy: uuid('created_by').references(() => memberships.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('event_series_tenant_id_key').on(t.tenantId, t.id),
    index('idx_event_series_tenant').on(t.tenantId, t.createdAt.desc()),
  ],
)

// ── skipped recurring occurrences (migration 0164) ──────────────────────────
// Written by lib/events/recurring.ts when an occurrence's stations were already
// booked. One row per (series, period); the manager resolves it (create the
// occurrence anyway, or dismiss) from the Events settings page.
export const eventSeriesSkips = pgTable(
  'event_series_skips',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Tenant-composite FK to event_series(tenant_id, id) lives in 0164.
    seriesId: uuid('series_id').notNull(),
    occurrencePeriod: date('occurrence_period').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('event_series_skips_series_period_key').on(t.seriesId, t.occurrencePeriod)],
)

// ── event matches (migration 0134, M15 #6) ──────────────────────────────────
// The bracket ENGINE is pure TypeScript in lib/events/bracket.ts; this is only
// where its output lives. Participants are event_registrations ids — the same
// identity the check-in list returns — so a team match and a solo match have
// the same shape and no participant data is duplicated here.
export const eventMatchSide = pgEnum('event_match_side', [
  'winners',
  'losers',
  'final',
  'round_robin',
  'points',
])

export const eventMatchStatus = pgEnum('event_match_status', [
  'pending',
  'ready',
  'completed',
  'bye',
  'void',
])

export const eventMatches = pgTable(
  'event_matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Composite FKs to (tenant_id, id) on events / event_registrations live in
    // 0134 — Drizzle models the columns, the database makes cross-tenant
    // impossible.
    eventId: uuid('event_id').notNull(),
    side: eventMatchSide('side').notNull(),
    round: integer('round').notNull(),
    position: integer('position').notNull(),
    participantA: uuid('participant_a'),
    participantB: uuid('participant_b'),
    status: eventMatchStatus('status').notNull().default('pending'),
    scoreA: integer('score_a'),
    scoreB: integer('score_b'),
    winner: uuid('winner'),
    /** 'played' or 'forfeit' (0178). A forfeit is recorded 0-0 with the other side winning. */
    resultKind: text('result_kind').notNull().default('played'),
    /**
     * The topology, written once at generation. Advancement FOLLOWS these
     * pointers rather than recomputing bracket maths at result time, so a
     * winner cannot land in the wrong slot.
     */
    winnerNextMatchId: uuid('winner_next_match_id'),
    winnerNextSlot: text('winner_next_slot'),
    /** Non-null only in double elimination (and the grand final → reset). */
    loserNextMatchId: uuid('loser_next_match_id'),
    loserNextSlot: text('loser_next_slot'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('event_matches_tenant_id_key').on(t.tenantId, t.id),
    // ONE match per coordinate — the database half of idempotent generation.
    unique('event_matches_coordinate_key').on(t.eventId, t.side, t.round, t.position),
    index('idx_event_matches_event').on(t.eventId, t.side, t.round, t.position),
    index('idx_event_matches_tenant').on(t.tenantId),
  ],
)

// ── event resource selection (migration 0130, M15 #4) ───────────────────────
// WHICH stations a 'specific'-scope event claims. This is the SELECTION, not
// the reservation: the reservation lives in `bookingSlots` rows carrying
// `eventId`, and only exists while the event status blocks. Keeping them apart
// is what lets a DRAFT event have a chosen line-up and reserve nothing.
export const eventResources = pgTable(
  'event_resources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Composite FKs to (tenant_id, id) on events / resources live in 0130 —
    // Drizzle models the columns, the database makes cross-tenant impossible.
    eventId: uuid('event_id').notNull(),
    resourceId: uuid('resource_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('event_resources_event_id_resource_id_key').on(t.eventId, t.resourceId),
    index('idx_event_resources_event').on(t.eventId),
    index('idx_event_resources_resource').on(t.tenantId, t.resourceId),
  ],
)

// ── event registrations, teams (migration 0127, M15 #3) ──────────────────────
// Capacity counts REGISTRATIONS: one entry per person for a solo event, one
// entry per TEAM for a team event. See the migration header for why, and for
// why every customer write goes through the SECURITY DEFINER functions rather
// than through a row policy — the rule is a table-level count under a lock,
// which no WITH CHECK can express.
export const eventRegistrationStatus = pgEnum('event_registration_status', [
  // Holds a place while the entrant pays; expires and releases it.
  'pending_payment',
  'registered',
  // Holds nothing, is never charged.
  'waitlisted',
  'cancelled',
  'checked_in',
])

export const eventTeamStatus = pgEnum('event_team_status', ['active', 'withdrawn'])

export const eventTeams = pgTable(
  'event_teams',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Composite FKs to (tenant_id, id) on events / customers live in 0127 —
    // Drizzle models the columns, the database makes cross-tenant impossible.
    eventId: uuid('event_id').notNull(),
    name: text('name').notNull(),
    captainCustomerId: uuid('captain_customer_id').notNull(),
    status: eventTeamStatus('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('event_teams_tenant_id_key').on(t.tenantId, t.id),
    // The target event_team_members FKs onto, so a member's team and a member's
    // event are provably the same event.
    unique('event_teams_event_id_key').on(t.tenantId, t.eventId, t.id),
    foreignKey({
      name: 'event_teams_event_fk',
      columns: [t.tenantId, t.eventId],
      foreignColumns: [events.tenantId, events.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'event_teams_captain_fk',
      columns: [t.tenantId, t.captainCustomerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    index('idx_event_teams_event').on(t.tenantId, t.eventId),
  ],
)

export const eventTeamMembers = pgTable(
  'event_team_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Carried here as well as on the team: it is what the three-column FK below
    // needs, and what makes "one team per event per customer" expressible.
    eventId: uuid('event_id').notNull(),
    teamId: uuid('team_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    isCaptain: boolean('is_captain').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'event_team_members_team_fk',
      columns: [t.tenantId, t.eventId, t.teamId],
      foreignColumns: [eventTeams.tenantId, eventTeams.eventId, eventTeams.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'event_team_members_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('cascade'),
    uniqueIndex('idx_event_team_members_unique').on(t.teamId, t.customerId),
    uniqueIndex('idx_event_team_members_one_per_event').on(t.tenantId, t.eventId, t.customerId),
    uniqueIndex('idx_event_team_members_captain').on(t.teamId).where(sql`${t.isCaptain}`),
    index('idx_event_team_members_customer').on(t.tenantId, t.customerId),
  ],
)

export const eventRegistrations = pgTable(
  'event_registrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    /** The M9 customer. There is no second registrant identity. */
    customerId: uuid('customer_id').notNull(),
    /** NULL for a solo entry; the team this entry IS, for a team event. */
    teamId: uuid('team_id'),
    status: eventRegistrationStatus('status').notNull(),
    /** Money RECEIVED, not money owed. The fee owed is always events.entryFee. */
    paidAmount: numeric('paid_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    /** Razorpay `pay_…`, written only by the verified-webhook path. */
    paymentReference: text('payment_reference'),
    /** The capacity hold; set exactly while status is 'pending_payment'. */
    paymentHoldExpiresAt: timestamp('payment_hold_expires_at', { withTimezone: true }),
    /** Money arrived, place could not be honoured. Twin of bookings.depositReviewRequired. */
    refundRequired: boolean('refund_required').notNull().default(false),
    /** What is owed back while refundRequired (0177). Kept in step by a trigger. */
    refundDueAmount: numeric('refund_due_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    /** Total already refunded, set by mark_event_registration_refunded() (0177). */
    refundedAmount: numeric('refunded_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    refundReference: text('refund_reference'),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    /** What the customer chose to show on the PUBLIC bracket (0178). Null = initials only. */
    publicDisplayName: text('public_display_name'),
    registeredAt: timestamp('registered_at', { withTimezone: true }),
    waitlistedAt: timestamp('waitlisted_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    /**
     * Unguessable bearer credential for day-of QR check-in (M15 #5, migration
     * 0131). Same pattern as bookings.confirmationToken (0026): a v4 uuid,
     * never derived from any id, resolved only as (tenantId, checkInToken)
     * under a staff session. The QR encodes this and nothing else.
     */
    checkInToken: uuid('check_in_token').notNull().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('event_registrations_tenant_id_key').on(t.tenantId, t.id),
    unique('event_registrations_tenant_token_key').on(t.tenantId, t.checkInToken),
    foreignKey({
      name: 'event_registrations_event_fk',
      columns: [t.tenantId, t.eventId],
      foreignColumns: [events.tenantId, events.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'event_registrations_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'event_registrations_team_fk',
      columns: [t.tenantId, t.eventId, t.teamId],
      foreignColumns: [eventTeams.tenantId, eventTeams.eventId, eventTeams.id],
    }).onDelete('cascade'),
    // THE duplicate-registration rule: at most one LIVE entry per customer per
    // event. Partial, so a cancelled entry does not block re-registering.
    uniqueIndex('idx_event_registrations_active')
      .on(t.tenantId, t.eventId, t.customerId)
      .where(sql`${t.status} in ('pending_payment','registered','waitlisted','checked_in')`),
    index('idx_event_registrations_event_status').on(t.eventId, t.status),
    index('idx_event_registrations_waitlist')
      .on(t.eventId, t.createdAt, t.id)
      .where(sql`${t.status} = 'waitlisted'`),
    index('idx_event_registrations_customer').on(t.tenantId, t.customerId, t.createdAt),
  ],
)

export const eventTeamsRelations = relations(eventTeams, ({ one, many }) => ({
  tenant: one(tenants, { fields: [eventTeams.tenantId], references: [tenants.id] }),
  event: one(events, { fields: [eventTeams.eventId], references: [events.id] }),
  members: many(eventTeamMembers),
}))

export const eventTeamMembersRelations = relations(eventTeamMembers, ({ one }) => ({
  team: one(eventTeams, { fields: [eventTeamMembers.teamId], references: [eventTeams.id] }),
  customer: one(customers, { fields: [eventTeamMembers.customerId], references: [customers.id] }),
}))

export const eventRegistrationsRelations = relations(eventRegistrations, ({ one }) => ({
  tenant: one(tenants, { fields: [eventRegistrations.tenantId], references: [tenants.id] }),
  event: one(events, { fields: [eventRegistrations.eventId], references: [events.id] }),
  customer: one(customers, { fields: [eventRegistrations.customerId], references: [customers.id] }),
  team: one(eventTeams, { fields: [eventRegistrations.teamId], references: [eventTeams.id] }),
}))

// ── Google Business Profile: connection + review cache (migration 0142) ──────
//
// FEATURE B, and unrelated to the customer review prompt on business_profiles
// (0141). That one is a link we send a customer TO; this is reading what
// Google already holds. Separate tables because they have opposite exposure:
// the credentials are never public, the reviews are public by design.

export const googleBusinessCredentials = pgTable('google_business_credentials', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  /** Google's own ids. The API parent is accounts/{a}/locations/{l}. Opaque. */
  googleAccountId: text('google_account_id').notNull(),
  googleLocationId: text('google_location_id').notNull(),
  /** The VENUE'S OWN OAuth client. Its Cloud project, its quota, its verification. */
  oauthClientId: text('oauth_client_id').notNull(),
  /** SECRET. Sealed with the same tenant-id AAD as the refresh token. */
  oauthClientSecretEncrypted: text('oauth_client_secret_encrypted').notNull(),
  /**
   * SECRET. AES-256-GCM sealed with the TENANT ID as AAD, so a row copied
   * between tenants fails to decrypt rather than authorising as the wrong
   * venue. Read ONLY by lib/reviews/google-credentials.ts.
   */
  /** Null until the owner completes Google's consent flow. See migration 0128. */
  refreshTokenEncrypted: text('refresh_token_encrypted'),
  connectedAt: timestamp('connected_at', { withTimezone: true }).notNull().defaultNow(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastSyncError: text('last_sync_error'),
  lastSyncAttempt: timestamp('last_sync_attempt', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const googleReviews = pgTable(
  'google_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Google's review id — THE idempotency key a re-sync updates on. */
    googleReviewId: text('google_review_id').notNull(),
    /** Null when the reviewer chose anonymity; Google really returns this. */
    reviewerName: text('reviewer_name'),
    /**
     * OPTIONAL (0143). Stored when Google supplies one, rendered by nothing:
     * the homepage draws initials, because an <img> here would hotlink
     * googleusercontent on every render and leak each visitor's IP to Google.
     * Kept so an avatar UI stays a rendering decision rather than a re-sync.
     */
    reviewerPhotoUrl: text('reviewer_photo_url'),
    /** 1–5. Google's ONE..FIVE enum is mapped at the API edge. CHECKed in SQL. */
    rating: smallint('rating').notNull(),
    /** Null for a rating with no words. */
    comment: text('comment'),
    /** Google's createTime, not our sync time — ordering must not reshuffle. */
    reviewCreatedAt: timestamp('review_created_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('google_reviews_tenant_review_key').on(t.tenantId, t.googleReviewId),
    index('idx_google_reviews_tenant_recent').on(t.tenantId, t.reviewCreatedAt.desc()),
  ],
)

export const googleBusinessCredentialsRelations = relations(googleBusinessCredentials, ({ one }) => ({
  tenant: one(tenants, { fields: [googleBusinessCredentials.tenantId], references: [tenants.id] }),
}))

export const googleReviewsRelations = relations(googleReviews, ({ one }) => ({
  tenant: one(tenants, { fields: [googleReviews.tenantId], references: [tenants.id] }),
}))

// ── messaging credits (migration 0186, M42) ──────────────────────────────────
// Booking confirmation / cancellation messages are prepaid in credits
// (WhatsApp 1, SMS 2). `arena_app` may read all three tables and write only
// `owner_enabled` + `low_balance_threshold`; credits and `platform_enabled`
// move solely on the owner connection, through the messaging_* SQL functions
// (lib/messaging/credits.ts). Never UPDATE credit_balance directly.
export const messagingSettings = pgTable('messaging_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  /** Platform admin only. Sending needs this AND ownerEnabled. */
  platformEnabled: boolean('platform_enabled').notNull().default(false),
  ownerEnabled: boolean('owner_enabled').notNull().default(false),
  lowBalanceThreshold: integer('low_balance_threshold').notNull().default(100),
  /** The live balance. CHECK >= 0 in the database. */
  creditBalance: integer('credit_balance').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// One row per booking + event + channel (the idempotency key). Not
// `notifications`: that table is the order-ready outbox and its channel enum
// only has 'sms' — see the header of migration 0186.
export const messageLog = pgTable(
  'message_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    /** 'confirmed' | 'cancelled' */
    event: text('event').notNull(),
    /** 'whatsapp' | 'sms' */
    channel: text('channel').notNull(),
    /** 'queued' | 'sent' | 'delivered' | 'failed' | 'skipped' */
    status: text('status').notNull().default('queued'),
    skipReason: text('skip_reason'),
    creditsCharged: integer('credits_charged').notNull().default(0),
    recipientPhone: text('recipient_phone'),
    providerMessageId: text('provider_message_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_message_log_once')
      .on(t.bookingId, t.event, t.channel)
      .where(sql`${t.bookingId} is not null`),
    index('idx_message_log_tenant').on(t.tenantId, t.createdAt.desc()),
    index('idx_message_log_provider_id')
      .on(t.providerMessageId)
      .where(sql`${t.providerMessageId} is not null`),
  ],
)

// Append-only (an UPDATE trigger refuses edits; arena_app has SELECT only).
export const messagingCreditLedger = pgTable(
  'messaging_credit_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** 'top_up' | 'adjustment' | 'reserve' | 'release' */
    kind: text('kind').notNull(),
    /** Signed: top_up +, reserve -, release +, adjustment either. */
    credits: integer('credits').notNull(),
    /** Top-ups only: rupees received for these credits. */
    rupeesReceived: numeric('rupees_received', { precision: 12, scale: 2 }),
    balanceAfter: integer('balance_after').notNull(),
    /** 'platform_admin' | 'system' */
    actorKind: text('actor_kind').notNull(),
    actorUserId: uuid('actor_user_id'),
    actorEmail: text('actor_email'),
    note: text('note'),
    messageLogId: uuid('message_log_id').references(() => messageLog.id),
    reversesId: uuid('reverses_id').references((): AnyPgColumn => messagingCreditLedger.id),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_ledger_tenant').on(t.tenantId, t.createdAt.desc())],
)

// ── "Book a demo" (migration 0197) ───────────────────────────────────────────
// Platform data: RLS on with no policy and no grant to arena_app, so only the
// owner connection (platform-admin actions, or the requester's own-row check)
// can touch these. The no-overlap exclusion constraint lives in the migration.

/** What the visitor answered. Every key is optional; the whole object is null when the survey was skipped. */
export type DemoSurvey = {
  venueTypes?: string[]
  problem?: string
  currentSystem?: string
  automateFirst?: string
  scale?: string
}

export const demoBookings = pgTable(
  'demo_bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull().unique(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    /** '10_12' | '14_16' | '18_20' — when to CALL, not an appointment. */
    preferredWindow: text('preferred_window').notNull(),
    /** What "Book a demo" was clicked from (a module name, say). Optional. */
    interest: text('interest'),
    survey: jsonb('survey').$type<DemoSurvey | null>(),
    /** pending | confirmed | rescheduled | completed | cancelled | no_show */
    status: text('status').notNull().default('pending'),
    scheduledStart: timestamp('scheduled_start', { withTimezone: true }),
    scheduledEnd: timestamp('scheduled_end', { withTimezone: true }),
    /** scheduledEnd + buffer: the range the no-overlap constraint protects. */
    holdEnd: timestamp('hold_end', { withTimezone: true }),
    durationMinutes: integer('duration_minutes'),
    representativeId: uuid('representative_id').references(() => users.id, { onDelete: 'set null' }),
    adminNotes: text('admin_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_demo_bookings_user').on(t.userId, t.createdAt),
    index('idx_demo_bookings_status').on(t.status, t.createdAt),
  ],
)

export const demoBookingHistory = pgTable(
  'demo_booking_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => demoBookings.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status'),
    detail: jsonb('detail').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_demo_history_booking').on(t.bookingId, t.createdAt)],
)

export const demoAvailabilitySettings = pgTable('demo_availability_settings', {
  id: boolean('id').primaryKey().default(true),
  timezone: text('timezone').notNull().default('Asia/Kolkata'),
  /** 0 = Sunday .. 6 = Saturday */
  workingDays: smallint('working_days').array().notNull(),
  workStart: time('work_start').notNull(),
  workEnd: time('work_end').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(15),
  bufferMinutes: integer('buffer_minutes').notNull().default(0),
  minNoticeHours: integer('min_notice_hours').notNull().default(2),
  maxAdvanceDays: integer('max_advance_days').notNull().default(30),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const demoBlockedDates = pgTable('demo_blocked_dates', {
  id: uuid('id').primaryKey().defaultRandom(),
  onDate: date('on_date').notNull().unique(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const demoBlockedSlots = pgTable(
  'demo_blocked_slots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    onDate: date('on_date').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_demo_blocked_slots_date').on(t.onDate)],
)

export const demoRepAvailability = pgTable(
  'demo_rep_availability',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    representativeId: uuid('representative_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dayOfWeek: smallint('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (t) => [unique('demo_rep_availability_unique').on(t.representativeId, t.dayOfWeek, t.startTime)],
)

// ── onboarding, demo clock, auth handoff (migration 0199) ────────────────────
/**
 * One row per user on the way to a workspace. Owner connection only (no grant to
 * arena_app), like users/sessions. Step 1 is the users row; the business step is
 * `businessCompletedAt`; the workspace step is `tenantId`.
 */
export const onboardingProgress = pgTable('onboarding_progress', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  businessName: text('business_name'),
  industry: tenantIndustry('industry'),
  /** E.164, e.g. +919876543210. */
  contactPhone: text('contact_phone'),
  city: text('city'),
  address: text('address'),
  slug: text('slug'),
  businessCompletedAt: timestamp('business_completed_at', { withTimezone: true }),
  tenantId: uuid('tenant_id')
    .unique()
    .references(() => tenants.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/** The demo clock. Written once by the server; a trigger makes started/expires immutable. */
export const workspaceDemos = pgTable('workspace_demos', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  durationSeconds: integer('duration_seconds').notNull(),
  convertedAt: timestamp('converted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Single-use hashed tokens carrying a session from the root domain to a workspace subdomain. */
export const authHandoffs = pgTable('auth_handoffs', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
