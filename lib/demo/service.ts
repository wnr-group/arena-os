import 'server-only'
import { randomInt } from 'node:crypto'
import { and, asc, desc, eq, gte, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm'
import { ownerDb } from '@/db'
import {
  demoAvailabilitySettings,
  demoBlockedDates,
  demoBlockedSlots,
  demoBookingHistory,
  demoBookings,
  demoRepAvailability,
  memberships,
  tenants,
  users,
  type DemoSurvey,
} from '@/db/schema'
import { pgError } from '@/lib/utils/errors'
import { addDays, todayInZone, zonedTimeToUtc } from '@/lib/booking/time'
import { ACTIVE_STATUSES, NEXT_STATUSES, type DemoStatus } from './constants'
import { findSlot, hhmm, slotsForDate, type DemoSettings, type RepHours, type Slot, type SlotContext } from './slots'

/** A message safe to show the person who triggered the action. */
export class DemoError extends Error {}

type Db = typeof ownerDb
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Q = Db | Tx

// ── settings ─────────────────────────────────────────────────────────────────

export async function loadSettings(db: Q = ownerDb): Promise<DemoSettings> {
  let [row] = await db.select().from(demoAvailabilitySettings).limit(1)
  if (!row) {
    await db.insert(demoAvailabilitySettings).values({ id: true, workingDays: [1, 2, 3, 4, 5, 6], workStart: '10:00', workEnd: '20:00' }).onConflictDoNothing()
    ;[row] = await db.select().from(demoAvailabilitySettings).limit(1)
  }
  return {
    timezone: row.timezone,
    workingDays: [...row.workingDays].sort((a, b) => a - b),
    workStart: hhmm(row.workStart),
    workEnd: hhmm(row.workEnd),
    durationMinutes: row.durationMinutes,
    bufferMinutes: row.bufferMinutes,
    minNoticeHours: row.minNoticeHours,
    maxAdvanceDays: row.maxAdvanceDays,
  }
}

export async function saveSettings(input: Omit<DemoSettings, 'timezone'> & { timezone?: string }): Promise<void> {
  if (hhmm(input.workEnd) <= hhmm(input.workStart)) throw new DemoError('Working hours must end after they start.')
  if (input.workingDays.length === 0) throw new DemoError('Pick at least one working day.')
  const tz = input.timezone ?? 'Asia/Kolkata'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
  } catch {
    throw new DemoError('Unknown timezone.')
  }
  await loadSettings()
  await ownerDb
    .update(demoAvailabilitySettings)
    .set({
      timezone: tz,
      workingDays: [...new Set(input.workingDays)].sort((a, b) => a - b),
      workStart: hhmm(input.workStart),
      workEnd: hhmm(input.workEnd),
      durationMinutes: input.durationMinutes,
      bufferMinutes: input.bufferMinutes,
      minNoticeHours: input.minNoticeHours,
      maxAdvanceDays: input.maxAdvanceDays,
      updatedAt: new Date(),
    })
    .where(eq(demoAvailabilitySettings.id, true))
}

export async function listBlocked() {
  const today = todayInZone((await loadSettings()).timezone)
  const [dates, slots] = await Promise.all([
    ownerDb.select().from(demoBlockedDates).where(gte(demoBlockedDates.onDate, today)).orderBy(asc(demoBlockedDates.onDate)),
    ownerDb.select().from(demoBlockedSlots).where(gte(demoBlockedSlots.onDate, today)).orderBy(asc(demoBlockedSlots.onDate), asc(demoBlockedSlots.startTime)),
  ])
  return {
    dates: dates.map((d) => ({ id: d.id, date: d.onDate, reason: d.reason })),
    slots: slots.map((s) => ({ id: s.id, date: s.onDate, start: hhmm(s.startTime), end: hhmm(s.endTime), reason: s.reason })),
  }
}

export async function addBlockedDate(date: string, reason: string | null): Promise<void> {
  await ownerDb.insert(demoBlockedDates).values({ onDate: date, reason }).onConflictDoUpdate({ target: demoBlockedDates.onDate, set: { reason } })
}
export async function removeBlockedDate(id: string): Promise<void> {
  await ownerDb.delete(demoBlockedDates).where(eq(demoBlockedDates.id, id))
}
export async function addBlockedSlot(date: string, start: string, end: string, reason: string | null): Promise<void> {
  if (hhmm(end) <= hhmm(start)) throw new DemoError('The blocked range must end after it starts.')
  await ownerDb.insert(demoBlockedSlots).values({ onDate: date, startTime: hhmm(start), endTime: hhmm(end), reason })
}
export async function removeBlockedSlot(id: string): Promise<void> {
  await ownerDb.delete(demoBlockedSlots).where(eq(demoBlockedSlots.id, id))
}

export async function listRepresentatives() {
  const reps = await ownerDb
    .select({ id: users.id, email: users.email, fullName: users.fullName })
    .from(users)
    .where(eq(users.isPlatformAdmin, true))
    .orderBy(asc(users.fullName), asc(users.email))
  const hours = await ownerDb.select().from(demoRepAvailability)
  return reps.map((r) => ({
    ...r,
    label: r.fullName?.trim() || r.email,
    hours: hours
      .filter((h) => h.representativeId === r.id)
      .map((h) => ({ dayOfWeek: h.dayOfWeek, start: hhmm(h.startTime), end: hhmm(h.endTime) }))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.start.localeCompare(b.start)),
  }))
}

/** Replace a representative's own weekly hours. An empty list means "follow the global hours". */
export async function saveRepHours(repId: string, hours: RepHours[]): Promise<void> {
  for (const h of hours) {
    if (hhmm(h.end) <= hhmm(h.start)) throw new DemoError('Each availability range must end after it starts.')
  }
  await requireRepresentative(ownerDb, repId)
  await ownerDb.transaction(async (tx) => {
    await tx.delete(demoRepAvailability).where(eq(demoRepAvailability.representativeId, repId))
    if (hours.length > 0) {
      await tx
        .insert(demoRepAvailability)
        .values(hours.map((h) => ({ representativeId: repId, dayOfWeek: h.dayOfWeek, startTime: hhmm(h.start), endTime: hhmm(h.end) })))
        .onConflictDoNothing()
    }
  })
}

async function requireRepresentative(db: Q, repId: string): Promise<void> {
  const [rep] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, repId), eq(users.isPlatformAdmin, true))).limit(1)
  if (!rep) throw new DemoError('Pick a platform team member as the representative.')
}

// ── slots ────────────────────────────────────────────────────────────────────

async function loadSlotContext(db: Q, date: string, repId: string, excludeBookingId: string | null, settings: DemoSettings): Promise<SlotContext> {
  const lo = zonedTimeToUtc(addDays(date, -1), '00:00', settings.timezone)
  const hi = zonedTimeToUtc(addDays(date, 2), '00:00', settings.timezone)
  const [blockedDates, blockedSlots, rep, busy] = await Promise.all([
    db.select({ d: demoBlockedDates.onDate }).from(demoBlockedDates).where(eq(demoBlockedDates.onDate, date)),
    db.select().from(demoBlockedSlots).where(eq(demoBlockedSlots.onDate, date)),
    db.select().from(demoRepAvailability).where(eq(demoRepAvailability.representativeId, repId)),
    db
      .select({ start: demoBookings.scheduledStart, holdEnd: demoBookings.holdEnd })
      .from(demoBookings)
      .where(
        and(
          eq(demoBookings.representativeId, repId),
          inArray(demoBookings.status, ACTIVE_STATUSES),
          gte(demoBookings.holdEnd, lo),
          lt(demoBookings.scheduledStart, hi),
          excludeBookingId ? ne(demoBookings.id, excludeBookingId) : undefined,
        ),
      ),
  ])
  return {
    now: new Date(),
    blockedDates: new Set(blockedDates.map((b) => b.d)),
    blockedSlots: blockedSlots.map((b) => ({ start: hhmm(b.startTime), end: hhmm(b.endTime) })),
    repHours: rep.length > 0 ? rep.map((r) => ({ dayOfWeek: r.dayOfWeek, start: hhmm(r.startTime), end: hhmm(r.endTime) })) : null,
    busy: busy.flatMap((b) => (b.start && b.holdEnd ? [{ start: b.start, holdEnd: b.holdEnd }] : [])),
  }
}

/** Bookable start times for one representative on one date (what the schedule dialog lists). */
export async function availableSlots(date: string, repId: string, excludeBookingId: string | null = null): Promise<{ time: string; start: string }[]> {
  const settings = await loadSettings()
  await requireRepresentative(ownerDb, repId)
  const ctx = await loadSlotContext(ownerDb, date, repId, excludeBookingId, settings)
  return slotsForDate(date, settings, ctx).map((s: Slot) => ({ time: s.time, start: s.start.toISOString() }))
}

// ── create (the visitor) ─────────────────────────────────────────────────────

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I
function newReference(): string {
  let s = ''
  for (let i = 0; i < 6; i++) s += REF_ALPHABET[randomInt(REF_ALPHABET.length)]
  return `DEMO-${s}`
}

export async function createBooking(input: {
  userId: string
  fullName: string
  email: string
  phone: string
  preferredWindow: string
  interest: string | null
  survey: DemoSurvey | null
}): Promise<{ id: string; reference: string }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await ownerDb.transaction(async (tx) => {
        const [row] = await tx
          .insert(demoBookings)
          .values({
            reference: newReference(),
            userId: input.userId,
            fullName: input.fullName,
            email: input.email,
            phone: input.phone,
            preferredWindow: input.preferredWindow,
            interest: input.interest,
            survey: input.survey,
            status: 'pending',
          })
          .returning({ id: demoBookings.id, reference: demoBookings.reference })
        await tx.insert(demoBookingHistory).values({
          bookingId: row.id,
          actorId: input.userId,
          action: 'created',
          toStatus: 'pending',
          detail: { surveyCompleted: input.survey !== null },
        })
        return row
      })
    } catch (e) {
      // A reference collision is astronomically unlikely, but retrying is free.
      if (pgError(e).code === '23505' && pgError(e).constraint?.includes('reference')) continue
      throw e
    }
  }
  throw new DemoError('Could not create your request. Please try again.')
}

// ── transitions (platform admin) ─────────────────────────────────────────────

async function lockBooking(tx: Tx, id: string) {
  const [b] = await tx.select().from(demoBookings).where(eq(demoBookings.id, id)).for('update').limit(1)
  if (!b) throw new DemoError('That demo request no longer exists.')
  return b
}

function assertCanMove(from: string, to: DemoStatus) {
  if (!NEXT_STATUSES[from as DemoStatus]?.includes(to)) {
    throw new DemoError(`A ${from.replace('_', '-')} demo cannot be moved to ${to.replace('_', '-')}.`)
  }
}

function friendly(e: unknown): never {
  if (e instanceof DemoError) throw e
  // The exclusion constraint is the last line of defence against a double booking.
  if (pgError(e).code === '23P01') throw new DemoError('That representative already has a demo at that time.')
  throw e
}

/** Confirm a pending request, or move a confirmed one — to a real, rule-checked slot. */
export async function scheduleBooking(actorId: string, input: { bookingId: string; representativeId: string; date: string; time: string; note?: string | null }) {
  try {
    await ownerDb.transaction(async (tx) => {
      // Serialise everyone scheduling this representative, so two admins cannot both take the last slot.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'demo-rep:' + input.representativeId}))`)
      const booking = await lockBooking(tx, input.bookingId)
      const to: DemoStatus = booking.status === 'pending' ? 'confirmed' : 'rescheduled'
      assertCanMove(booking.status, to)
      await requireRepresentative(tx, input.representativeId)

      const settings = await loadSettings(tx)
      const ctx = await loadSlotContext(tx, input.date, input.representativeId, booking.id, settings)
      const slot = findSlot(input.date, input.time, settings, ctx)
      if (!slot) throw new DemoError('That time is not available. Pick another slot.')

      await tx
        .update(demoBookings)
        .set({
          status: to,
          scheduledStart: slot.start,
          scheduledEnd: slot.end,
          holdEnd: slot.holdEnd,
          durationMinutes: settings.durationMinutes,
          representativeId: input.representativeId,
          updatedAt: new Date(),
        })
        .where(eq(demoBookings.id, booking.id))
      await tx.insert(demoBookingHistory).values({
        bookingId: booking.id,
        actorId,
        action: to === 'confirmed' ? 'confirmed' : 'rescheduled',
        fromStatus: booking.status,
        toStatus: to,
        detail: {
          start: slot.start.toISOString(),
          representativeId: input.representativeId,
          previousStart: booking.scheduledStart?.toISOString() ?? null,
          note: input.note ?? null,
        },
      })
    })
  } catch (e) {
    friendly(e)
  }
}

/** Change who takes a demo. On a scheduled demo the new representative must be free at that time. */
export async function assignRepresentative(actorId: string, bookingId: string, representativeId: string) {
  try {
    await ownerDb.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'demo-rep:' + representativeId}))`)
      const booking = await lockBooking(tx, bookingId)
      if (!['pending', 'confirmed', 'rescheduled'].includes(booking.status)) {
        throw new DemoError('This demo is closed, so its representative cannot change.')
      }
      await requireRepresentative(tx, representativeId)
      if (booking.representativeId === representativeId) return

      if (ACTIVE_STATUSES.includes(booking.status as DemoStatus) && booking.scheduledStart && booking.holdEnd) {
        const [clash] = await tx
          .select({ id: demoBookings.id })
          .from(demoBookings)
          .where(
            and(
              eq(demoBookings.representativeId, representativeId),
              inArray(demoBookings.status, ACTIVE_STATUSES),
              ne(demoBookings.id, booking.id),
              lt(demoBookings.scheduledStart, booking.holdEnd),
              sql`${demoBookings.holdEnd} > ${booking.scheduledStart}`,
            ),
          )
          .limit(1)
        if (clash) throw new DemoError('That representative already has a demo at that time.')
      }

      await tx.update(demoBookings).set({ representativeId, updatedAt: new Date() }).where(eq(demoBookings.id, booking.id))
      await tx.insert(demoBookingHistory).values({
        bookingId: booking.id,
        actorId,
        action: 'reassigned',
        fromStatus: booking.status,
        toStatus: booking.status,
        detail: { from: booking.representativeId, to: representativeId },
      })
    })
  } catch (e) {
    friendly(e)
  }
}

/** cancelled / completed / no_show. Leaving an active status releases the representative's slot. */
export async function closeBooking(actorId: string, bookingId: string, to: 'cancelled' | 'completed' | 'no_show', reason: string | null) {
  await ownerDb.transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    assertCanMove(booking.status, to)
    await tx.update(demoBookings).set({ status: to, updatedAt: new Date() }).where(eq(demoBookings.id, booking.id))
    await tx.insert(demoBookingHistory).values({
      bookingId: booking.id,
      actorId,
      action: to,
      fromStatus: booking.status,
      toStatus: to,
      detail: reason ? { reason } : null,
    })
  })
}

export async function saveNotes(actorId: string, bookingId: string, notes: string): Promise<void> {
  await ownerDb.transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const next = notes.trim() === '' ? null : notes.trim()
    if (next === booking.adminNotes) return
    await tx.update(demoBookings).set({ adminNotes: next, updatedAt: new Date() }).where(eq(demoBookings.id, booking.id))
    await tx.insert(demoBookingHistory).values({
      bookingId: booking.id,
      actorId,
      action: 'note',
      fromStatus: booking.status,
      toStatus: booking.status,
      detail: { cleared: next === null },
    })
  })
}

// ── reads ────────────────────────────────────────────────────────────────────

/** The workspace name of the requester's first membership, when they have one. */
const businessNameSql = sql<string | null>`(select t.name from ${memberships} m join ${tenants} t on t.id = m.tenant_id where m.user_id = ${demoBookings.userId} order by m.created_at asc limit 1)`
const repNameSql = sql<string | null>`(select coalesce(nullif(btrim(u.full_name), ''), u.email) from ${users} u where u.id = ${demoBookings.representativeId})`

export type DemoListFilters = {
  q?: string
  status?: DemoStatus
  /** created-date range, YYYY-MM-DD in the demo timezone (inclusive) */
  from?: string
  to?: string
  sort?: 'created' | 'scheduled' | 'name' | 'status'
  dir?: 'asc' | 'desc'
  page?: number
  pageSize?: number
}

export async function listBookings(f: DemoListFilters) {
  const { timezone } = await loadSettings()
  const pageSize = f.pageSize ?? 20
  const page = Math.max(1, f.page ?? 1)
  const term = f.q?.trim()
  const where = and(
    f.status ? eq(demoBookings.status, f.status) : undefined,
    f.from ? gte(demoBookings.createdAt, zonedTimeToUtc(f.from, '00:00', timezone)) : undefined,
    f.to ? lt(demoBookings.createdAt, zonedTimeToUtc(addDays(f.to, 1), '00:00', timezone)) : undefined,
    term
      ? or(
          ilike(demoBookings.fullName, `%${term}%`),
          ilike(demoBookings.email, `%${term}%`),
          ilike(demoBookings.phone, `%${term}%`),
          ilike(demoBookings.reference, `%${term}%`),
        )
      : undefined,
  )
  const dir = f.dir === 'asc' ? asc : desc
  const orderCol =
    f.sort === 'scheduled' ? demoBookings.scheduledStart : f.sort === 'name' ? demoBookings.fullName : f.sort === 'status' ? demoBookings.status : demoBookings.createdAt

  const [rows, [count]] = await Promise.all([
    ownerDb
      .select({
        id: demoBookings.id,
        reference: demoBookings.reference,
        fullName: demoBookings.fullName,
        email: demoBookings.email,
        phone: demoBookings.phone,
        preferredWindow: demoBookings.preferredWindow,
        survey: demoBookings.survey,
        status: demoBookings.status,
        scheduledStart: demoBookings.scheduledStart,
        durationMinutes: demoBookings.durationMinutes,
        createdAt: demoBookings.createdAt,
        businessName: businessNameSql,
        representativeName: repNameSql,
      })
      .from(demoBookings)
      .where(where)
      .orderBy(sql`${dir(orderCol)} nulls last`, desc(demoBookings.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    ownerDb.select({ n: sql<number>`count(*)::int` }).from(demoBookings).where(where),
  ])
  return { rows, total: count?.n ?? 0, page, pageSize, timezone }
}

export async function bookingStats() {
  const [r] = await ownerDb
    .select({
      total: sql<number>`count(*)::int`,
      pending: sql<number>`(count(*) filter (where ${demoBookings.status} = 'pending'))::int`,
      confirmed: sql<number>`(count(*) filter (where ${demoBookings.status} in ('confirmed', 'rescheduled')))::int`,
      upcoming: sql<number>`(count(*) filter (where ${demoBookings.status} in ('confirmed', 'rescheduled') and ${demoBookings.scheduledStart} > now()))::int`,
      completed: sql<number>`(count(*) filter (where ${demoBookings.status} = 'completed'))::int`,
      cancelled: sql<number>`(count(*) filter (where ${demoBookings.status} = 'cancelled'))::int`,
    })
    .from(demoBookings)
  return r ?? { total: 0, pending: 0, confirmed: 0, upcoming: 0, completed: 0, cancelled: 0 }
}

export async function bookingDetail(id: string) {
  const [row] = await ownerDb
    .select({
      booking: demoBookings,
      accountEmail: users.email,
      accountName: users.fullName,
      businessName: businessNameSql,
      representativeName: repNameSql,
    })
    .from(demoBookings)
    .leftJoin(users, eq(users.id, demoBookings.userId))
    .where(eq(demoBookings.id, id))
    .limit(1)
  if (!row) return null

  const history = await ownerDb
    .select({
      id: demoBookingHistory.id,
      action: demoBookingHistory.action,
      fromStatus: demoBookingHistory.fromStatus,
      toStatus: demoBookingHistory.toStatus,
      detail: demoBookingHistory.detail,
      createdAt: demoBookingHistory.createdAt,
      actorEmail: users.email,
      actorName: users.fullName,
    })
    .from(demoBookingHistory)
    .leftJoin(users, eq(users.id, demoBookingHistory.actorId))
    .where(eq(demoBookingHistory.bookingId, id))
    .orderBy(desc(demoBookingHistory.createdAt))
  return { ...row, history, timezone: (await loadSettings()).timezone }
}

/** Appointments whose start falls in [fromDate, toDate) (YYYY-MM-DD, demo timezone). Cancelled demos are left out. */
export async function calendarEvents(fromDate: string, toDate: string) {
  const { timezone } = await loadSettings()
  const rows = await ownerDb
    .select({
      id: demoBookings.id,
      reference: demoBookings.reference,
      fullName: demoBookings.fullName,
      status: demoBookings.status,
      start: demoBookings.scheduledStart,
      end: demoBookings.scheduledEnd,
      representativeId: demoBookings.representativeId,
      survey: demoBookings.survey,
      businessName: businessNameSql,
      representativeName: repNameSql,
    })
    .from(demoBookings)
    .where(
      and(
        ne(demoBookings.status, 'cancelled'),
        gte(demoBookings.scheduledStart, zonedTimeToUtc(fromDate, '00:00', timezone)),
        lt(demoBookings.scheduledStart, zonedTimeToUtc(toDate, '00:00', timezone)),
      ),
    )
    .orderBy(asc(demoBookings.scheduledStart))
  return { timezone, events: rows.flatMap((r) => (r.start && r.end ? [{ ...r, start: r.start, end: r.end }] : [])) }
}

// ── the requester's own view ─────────────────────────────────────────────────

/** A booking the signed-in user raised. Anyone else's reference reads as "not found". */
export async function myBooking(userId: string, reference: string) {
  const [row] = await ownerDb
    .select({
      reference: demoBookings.reference,
      fullName: demoBookings.fullName,
      email: demoBookings.email,
      phone: demoBookings.phone,
      preferredWindow: demoBookings.preferredWindow,
      interest: demoBookings.interest,
      survey: demoBookings.survey,
      status: demoBookings.status,
      scheduledStart: demoBookings.scheduledStart,
      scheduledEnd: demoBookings.scheduledEnd,
      durationMinutes: demoBookings.durationMinutes,
      representativeName: repNameSql,
      createdAt: demoBookings.createdAt,
    })
    .from(demoBookings)
    .where(and(eq(demoBookings.reference, reference.toUpperCase()), eq(demoBookings.userId, userId)))
    .limit(1)
  return row ? { ...row, timezone: (await loadSettings()).timezone } : null
}

export async function myBookings(userId: string) {
  return ownerDb
    .select({
      reference: demoBookings.reference,
      status: demoBookings.status,
      preferredWindow: demoBookings.preferredWindow,
      scheduledStart: demoBookings.scheduledStart,
      createdAt: demoBookings.createdAt,
    })
    .from(demoBookings)
    .where(eq(demoBookings.userId, userId))
    .orderBy(desc(demoBookings.createdAt))
    .limit(20)
}
