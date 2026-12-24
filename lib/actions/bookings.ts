'use server'

import { dispatchBookingMessage } from '@/lib/messaging/dispatch'
import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { POS_PAYMENT_METHODS } from '@/lib/billing/payments'
import { withUser } from '@/db'
import { bookings, bookingSlots, paymentIntents } from '@/db/schema'
import { advancePaidTotal, hasUnconsumedAdvance } from '@/lib/booking/advance-ledger'
import { sweepTenantHolds } from '@/lib/booking/payment-hold'
import { GridRefusedError, resolveGridOverride } from '@/lib/booking/slot-grid'
import { findLiveBilling, writeAudit } from '@/lib/billing/invoice'
import { planReschedule, rescheduleBookingCore } from '@/lib/booking/reschedule'
import { maxAdvanceDaysOrDefault, slotStepOrDefault } from '@/lib/booking/settings-server'
import { todayInZone } from '@/lib/booking/time'
import { requireContext, requireManager, AuthError } from '@/lib/auth/guard'
import { sendBookingRescheduledNotification } from '@/lib/notifications/booking-reschedule'
import { getConfiguredProvider } from '@/lib/notifications/provider'
import { canManageWalkins, isManager } from '@/lib/auth/roles'
import {
  createBookingCore,
  priceBookingSlots,
  assertWithinAdvanceWindow,
  seatTableSessionCore,
  requestBillCore,
  transferTableCore,
  mergeTablesCore,
  splitTableCore,
  assertBookingFullyPaid,
  undoCheckInCore,
  BookingError,
} from '@/lib/booking/service'
import {
  startWalkinCore,
  checkoutWalkinCore,
  extendWalkinCore,
  correctWalkinEndTimeCore,
  reopenWalkinCore,
  previewWalkinCheckout as previewWalkinCheckoutCore,
  listWalkinResources as listWalkinResourcesForBranch,
  listActiveWalkins,
  WALKIN_MIN_DURATION_MINUTES,
  WALKIN_MAX_DURATION_MINUTES,
  WALKIN_DURATION_STEP_MINUTES,
  WALKIN_EXTEND_MAX_MINUTES,
  type WalkinResourceOption,
} from '@/lib/booking/walkin'
import { BillingError } from '@/lib/billing/invoice'
import { ReservationConflictError, assertCanOverride } from '@/lib/reservations/guard'
import { seatReservationCore } from '@/lib/reservations/service'
import { loadWeekendDays } from '@/lib/settings/business-profile'
import { cancelOpenOrdersForBooking } from '@/lib/orders/service'
import { isValidPhone } from '@/lib/customers/phone'
import { findCustomerByRawPhone } from '@/lib/customers/service'
import { zodErrorMessage, pgError } from '@/lib/utils/errors'

type CreateResult = {
  error?: string
  bookingId?: string
  bookingNumber?: string
  reservationConflict?: boolean
  gridRefusal?: { canOverride: boolean }
}
type Result = { error?: string; reservationConflict?: boolean; gridRefusal?: { canOverride: boolean } }

function fail(e: unknown): Result {
  if (e instanceof GridRefusedError) return { error: e.message, gridRefusal: { canOverride: e.canOverride } }
  if (e instanceof AuthError || e instanceof BookingError || e instanceof BillingError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const pg = pgError(e)
  // 23P01 = exclusion_violation: the exclusion constraint caught an overlap.
  if (pg?.code === '23P01') {
    return { error: 'That time was just taken for one of the selected resources. Please pick another slot.' }
  }
  // 23505 on idx_bookings_open_table_session = someone else just seated (or
  // was just transferred/split onto) this table (see 0071_table_sessions.sql)
  // — the DB caught the race, not us.
  if (pg?.code === '23505' && pg.constraint === 'idx_bookings_open_table_session') {
    return { error: 'That table was just taken. Pick another table.' }
  }
  return { error: e instanceof Error ? e.message : 'Something went wrong.' }
}

// M33: add-ons rented with a slot / walk-in. createBookingCore / startWalkinCore
// re-validate every id (active, same branch, same resource type), re-check
// stock under a catalog lock and snapshot name/rate — this schema only shapes.
const addonRequestsSchema = z
  .array(z.object({ addonId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(99) }))
  .max(50)
  .optional()

const advanceTendersSchema = z
  .array(z.object({ method: z.enum(POS_PAYMENT_METHODS), amount: z.coerce.number().positive() }))
  .default([])

const createInput = z.object({
  branchId: z.string().uuid(),
  customerName: z.string().trim().min(1, 'Customer name is required.'),
  customerPhone: z
    .string()
    .trim()
    .min(1, 'Phone number is required.')
    .refine((v) => isValidPhone(v), 'Enter a valid 10-digit phone number.'),
  customerEmail: z.string().trim().email().optional().or(z.literal('')),
  notes: z.string().trim().optional(),
  source: z.enum(['walk_in', 'staff', 'online']).default('staff'),
  discount: z.coerce.number().min(0).default(0),
  deposit: z.coerce.number().min(0).default(0),
  // M30 #2: advance tenders collected before this booking existed, one per
  // mode — gaming_cafe only. createBookingCore re-validates every tender and
  // the tenant's industry itself, never trusting this schema alone.
  advanceTenders: advanceTendersSchema,
  slots: z
    .array(
      z.object({
        resourceId: z.string().uuid(),
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
        // M24 #4: an optional named setup for this slot — priceBookingSlots
        // re-validates it belongs to this resource/tenant and is active, same
        // as quoteBookingInput's setupId above.
        setupId: z.string().uuid().optional(),
        addons: addonRequestsSchema,
      }),
    )
    .min(1, 'Add at least one resource slot'),
  // M21 per-head #4: player count for a per_head resource type — required
  // (and validated against min_players) by priceBookingSlots itself when a
  // slot's resource type turns out to be per_head; meaningless and ignored
  // otherwise.
  headCount: z.coerce.number().int().min(1).max(1000).optional(),
  /**
   * Manager/owner override of the slot-grid rule (outside working hours, off the
   * step grid). Honoured ONLY for those roles, only when the grid actually
   * refuses, and always audited with this reason.
   */
  gridOverrideReason: z.string().trim().min(1).max(500).optional(),
})

/** Server action: create a booking across one or more resource slots for the signed-in tenant. */
export async function createBooking(input: z.input<typeof createInput>): Promise<CreateResult> {
  try {
    const ctx = await requireContext()
    const v = createInput.parse(input)
    // An expired unpaid online hold still occupies its slot until swept; release it
    // here so a lapsed hold never blocks staff (best-effort, never throws).
    await sweepTenantHolds(ctx.tenant.id)

    const bookingCtx = { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId }
    const result = await withUser(ctx.user.id, async (tx) => {
      // The wizard only ever offers grid times; refuse a request that isn't on it
      // unless a manager/owner overrides with a reason (checked HERE, server-side).
      const gridError = await resolveGridOverride(tx, bookingCtx, v.branchId, v.slots, {
        mayOverride: isManager(ctx.role),
        reason: v.gridOverrideReason,
      })
      const created = await createBookingCore(tx, bookingCtx, v)
      if (gridError) {
        await writeAudit(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, {
          action: 'booking.grid_override',
          entityType: 'booking',
          entityId: created.id,
          before: {},
          after: { refusal: gridError, reason: v.gridOverrideReason, slots: v.slots.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })) },
        })
      }
      return created
    })

    dispatchBookingMessage(result.id, 'confirmed')
    revalidatePath('/dashboard/bookings')
    return { bookingId: result.id, bookingNumber: result.bookingNumber }
  } catch (e) {
    return fail(e)
  }
}

const quoteBookingInput = z.object({
  branchId: z.string().uuid(),
  resourceId: z.string().uuid(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  // M21 per-head #4: required only when the resource turns out to be
  // per_head — priceBookingSlots itself validates that, same as createBooking.
  headCount: z.coerce.number().int().min(1).max(1000).optional(),
  // M24 #2: an optional named setup for this resource — priceBookingSlots
  // re-validates it belongs to this resource/tenant and is active, same as
  // headCount above.
  setupId: z.string().uuid().optional(),
})

/**
 * Happy hours #2: read-only price quote for the staff "New Booking" wizard's
 * (FutureWizard.tsx) live estimate — the exact same priceBookingSlots call
 * createBooking itself makes (day rate -> happy-hour discount per segment ->
 * x players, see lib/booking/service.ts), so what the wizard shows before
 * booking can never drift from what createBooking actually charges. Writes
 * nothing, same "preview, don't commit" shape as previewWalkinCheckout below.
 *
 * No extra role/industry gate beyond requireContext() — same as createBooking
 * itself, which this merely previews.
 *
 * M24 #2: also accepts an optional setupId, so a studio wizard can quote a
 * named setup's flat rate (hourly or per-day) the same way it already quotes
 * a per_head resource's headCount — priceBookingSlots resolves and validates
 * it identically for both create and quote.
 */
export async function quoteBooking(
  input: z.input<typeof quoteBookingInput>,
): Promise<{ error?: string; total?: number }> {
  try {
    const ctx = await requireContext()
    const v = quoteBookingInput.parse(input)

    const result = await withUser(ctx.user.id, async (tx) => {
      const priced = await priceBookingSlots(tx, { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone }, {
        branchId: v.branchId,
        slots: [{ resourceId: v.resourceId, startsAt: v.startsAt, endsAt: v.endsAt, setupId: v.setupId }],
        headCount: v.headCount,
      })
      // M37 #2: the quote refuses what createBooking would refuse.
      await assertWithinAdvanceWindow(tx, { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone }, priced.slots)
      return priced
    })
    return { total: result.subtotal }
  } catch (e) {
    return fail(e)
  }
}

const WALKIN_INDUSTRY_ERROR = 'Walk-ins are not enabled for this business.'

const startWalkinInput = z
  .object({
    branchId: z.string().uuid(),
    resourceId: z.string().uuid(),
    phone: z
      .string()
      .trim()
      .min(1, 'Phone number is required.')
      .refine((v) => isValidPhone(v), 'Enter a valid 10-digit phone number.'),
    name: z.string().trim().optional(),
    startAt: z.string().datetime(),
    mode: z.enum(['open_tab', 'timed']),
    durationMin: z.coerce.number().int().optional(),
    // M21 per-head #4: player count for a per_head station — required (and
    // validated against min_players) by startWalkinCore itself when the
    // resource turns out to be per_head; ignored otherwise.
    headCount: z.coerce.number().int().min(1).max(1000).optional(),
    // M24 #7: an optional named per-hour setup (studio industries only) —
    // startWalkinCore re-validates it (this resource + tenant, active,
    // per-hour, industry) and refuses anything else; never trusted as sent.
    setupId: z.string().uuid().optional(),
    // M30 #2: advance tenders collected before this walk-in started —
    // gaming_cafe only. startWalkinCore re-validates them and the industry.
    advanceTenders: advanceTendersSchema,
    // M33: add-ons rented with this session — stock-checked at start, priced
    // at checkout.
    addons: addonRequestsSchema,
  })
  .superRefine((v, ctx) => {
    if (v.mode !== 'timed') return
    if (
      v.durationMin === undefined ||
      v.durationMin < WALKIN_MIN_DURATION_MINUTES ||
      v.durationMin > WALKIN_MAX_DURATION_MINUTES ||
      v.durationMin % WALKIN_DURATION_STEP_MINUTES !== 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['durationMin'],
        message: `Pick a duration between ${WALKIN_MIN_DURATION_MINUTES} minutes and ${WALKIN_MAX_DURATION_MINUTES / 60} hours, in ${WALKIN_DURATION_STEP_MINUTES}-minute steps.`,
      })
    }
  })

/**
 * Start a walk-in session (M21 #3) — the non-restaurant sibling of seatTable.
 * Gated at the action layer like every other industry-scoped action here: a
 * restaurant tenant (which uses M17 Seat-a-party instead) or a role outside
 * WALKIN_ROLES gets rejected here regardless of what the client sent, even if
 * the chooser/start form were somehow bypassed.
 */
export async function startWalkin(input: z.input<typeof startWalkinInput>): Promise<CreateResult> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to start a walk-in.')
    }
    const v = startWalkinInput.parse(input)
    // An expired unpaid online hold still occupies its slot until swept; release it
    // here so a lapsed hold never blocks staff (best-effort, never throws).
    await sweepTenantHolds(ctx.tenant.id)

    const result = await withUser(ctx.user.id, (tx) =>
      startWalkinCore(
        tx,
        { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId },
        v,
      ),
    )

    // Sent only when the walk-in left a phone number (the sender no-ops otherwise).
    dispatchBookingMessage(result.id, 'confirmed')
    revalidatePath('/dashboard/bookings')
    return { bookingId: result.id, bookingNumber: result.bookingNumber }
  } catch (e) {
    return fail(e)
  }
}

/**
 * Free/occupied hourly stations for the walk-in start form's station picker.
 * Same industry/role gate as startWalkin — read-only, but a restaurant
 * tenant or unauthorized role has no legitimate reason to see it either.
 *
 * M22 bugfix: also returns the tenant's weekend_days, alongside each
 * resource's weekendRate (WalkinResourceOption) — the form combines them
 * with lib/booking/rate.ts's isWeekendDay/resolveDayRate (the SAME pure
 * resolver startWalkinCore itself uses) to show a live rate estimate that
 * tracks the staff-chosen start time, instead of always showing the
 * weekday rate even when that start time falls on a weekend.
 */
export async function listWalkinResources(
  branchId: string,
): Promise<{ error?: string; resources?: WalkinResourceOption[]; weekendDays?: number[] }> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to start a walk-in.')
    }
    // Lapsed unpaid online holds still count as occupied until swept; release them
    // first so the picker doesn't show a free station as busy (best-effort).
    await sweepTenantHolds(ctx.tenant.id)
    const [resources, weekendDays] = await Promise.all([
      listWalkinResourcesForBranch(ctx, branchId),
      withUser(ctx.user.id, (tx) => loadWeekendDays(tx, ctx.tenant.id)),
    ])
    return { resources, weekendDays }
  } catch (e) {
    return fail(e)
  }
}

const checkoutWalkinInput = z.object({
  bookingId: z.string().uuid(),
  // Absent means "now" — see checkoutWalkinCore's default.
  endAt: z.string().datetime().optional(),
  // M21 per-head #4: an edited player count for a per_head walk-in — absent
  // means "keep whatever was captured at start" (see resolveHeadCount in
  // lib/booking/walkin.ts). Like endAt, this travels with the preview/
  // checkout pair and is only WRITTEN to booking_slots/bookings at the
  // moment checkoutWalkinCore actually runs, never by the preview.
  headCount: z.coerce.number().int().min(1).max(1000).optional(),
})

type CheckoutWalkinResult = { error?: string; bookingId?: string; total?: number }

/**
 * Read-only: what checkoutWalkin would charge for the given end time, for the
 * checkout dialog's live-updating amount as the operator nudges the ±30-min
 * slider. Same gate as starting a walk-in — closing one is the same
 * capability. Writes nothing; the real checkoutWalkin re-derives this from
 * scratch under a lock.
 */
export async function previewWalkinCheckout(
  input: z.input<typeof checkoutWalkinInput>,
): Promise<{
  error?: string
  total?: number
  /** M33: the add-on share of `total` (already included in it). */
  addonTotal?: number
  billableEnd?: string
  /** M21 per-head #4: the head count this preview priced at (echoes back
   *  input.headCount when provided, else whatever was captured at start),
   *  plus the type's live min_players — so the checkout dialog's Players
   *  control can initialise and validate without a second round trip. */
  headCount?: number
  minPlayers?: number
  pricingMode?: string
}> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to check out a walk-in.')
    }
    const v = checkoutWalkinInput.parse(input)
    const result = await withUser(ctx.user.id, (tx) =>
      previewWalkinCheckoutCore(tx, { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone }, v),
    )
    return result
  } catch (e) {
    return fail(e)
  }
}

/**
 * Close out a walk-in's session — an open tab's end time (M21 #4) or a timed
 * session's committed end plus any extensions (M21 #5, blocked until the
 * operator extends past "now" if it's already passed): prices it and freezes
 * the slot (checkoutWalkinCore), same as before.
 *
 * M22 follow-up (user-reported): this used to ALSO raise the invoice in the
 * same transaction, straight to the amount checkoutWalkinCore computed, with
 * no chance to review it or apply a discount first — unlike a reserved
 * booking, which always goes through the POS bill screen (review the
 * amount, optionally discount/promo/loyalty/comp, THEN "Generate bill")
 * before an invoice exists. Closing a walk-in tab no longer raises the
 * invoice at all: it now hands off to that SAME bill screen
 * (/pos/[bookingId] → BillScreen) instead, exactly like a reserved booking —
 * getBillableForBooking already renders a checked-out-but-unbilled walk-in
 * correctly (loadBookingLines bills it as one qty=1 line at the frozen
 * slot_total the instant ends_at/slot_total are set, same as any other
 * pre-bill booking), so no new pre-bill code was needed here, only removing
 * the invoice step.
 *
 * canManageWalkins (receptionist/floor_staff included, M21 #7) still gates
 * CLOSING the tab — nothing changes there. What changed is who may then
 * raise the bill on that follow-on screen: canBillBooking (lib/auth/roles.ts)
 * carries the SAME walk-in exception forward into createInvoiceForBooking/
 * previewPromoCodeForBooking (lib/actions/billing.ts) and the /pos page
 * itself, so on-shift floor staff can still close AND bill a walk-in
 * themselves, without a cashier handoff — see canBillBooking's own doc
 * comment for the full reasoning. A RESERVED booking on that same screen
 * still requires plain canBill, unchanged.
 *
 * The booking itself is NOT marked completed here — a walk-in (non-restaurant)
 * now auto-completes when the invoice raised from the bill screen is fully
 * settled (completeBookingIfFullySettled, via recordPayment), not by a separate
 * manual step.
 */
export async function checkoutWalkin(input: z.input<typeof checkoutWalkinInput>): Promise<CheckoutWalkinResult> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to check out a walk-in.')
    }
    const v = checkoutWalkinInput.parse(input)

    const result = await withUser(ctx.user.id, (tx) =>
      checkoutWalkinCore(tx, { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId }, v),
    )

    revalidatePath('/dashboard/bookings')
    revalidatePath(`/dashboard/pos/${result.bookingId}`)
    return { bookingId: result.bookingId, total: result.total }
  } catch (e) {
    return fail(e)
  }
}

const extendWalkinInput = z.object({
  bookingId: z.string().uuid(),
  addMinutes: z.coerce.number().int().min(1).max(WALKIN_EXTEND_MAX_MINUTES),
})

type ExtendWalkinResult = { error?: string; bookingId?: string; committedEndAt?: string }

/**
 * Push a timed walk-in's committed end forward (M21 #5) — the countdown
 * badge re-arms from whatever `committedEndAt` this returns. Same gate as
 * starting/checking out a walk-in; no money moves here, only at checkout.
 */
export async function extendWalkin(input: z.input<typeof extendWalkinInput>): Promise<ExtendWalkinResult> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to extend a walk-in.')
    }
    const v = extendWalkinInput.parse(input)
    // An expired unpaid online hold still occupies its slot until swept; release it
    // here so a lapsed hold never blocks staff (best-effort, never throws).
    await sweepTenantHolds(ctx.tenant.id)

    const result = await withUser(ctx.user.id, (tx) => extendWalkinCore(tx, { tenantId: ctx.tenant.id }, v))

    revalidatePath('/dashboard/bookings')
    return result
  } catch (e) {
    // 23P01 here specifically means the extension would now overlap
    // something else booked on this resource right after the OLD committed
    // end — friendlier than the generic "pick another slot" wording, which
    // reads oddly for an in-progress session that isn't being re-slotted.
    const pg = pgError(e)
    if (pg?.code === '23P01') {
      return { error: 'Can’t extend — this device has another booking starting soon. Try a shorter extension.' }
    }
    return fail(e)
  }
}

const correctWalkinEndTimeInput = z.object({
  bookingId: z.string().uuid(),
  newEndAt: z.string().datetime(),
})

/**
 * Set a timed walk-in's committed end to a correct absolute time, earlier or
 * later (M31 #1) — the way back from an accidental extend. A sibling of
 * extendWalkin, which is left untouched. Same gate as every other walk-in
 * action; no money moves here, the new window is priced at checkout.
 */
export async function correctWalkinEndTime(
  input: z.input<typeof correctWalkinEndTimeInput>,
): Promise<ExtendWalkinResult> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to change a walk-in’s end time.')
    }
    const v = correctWalkinEndTimeInput.parse(input)
    // An expired unpaid online hold still occupies its slot until swept; release it
    // here so a lapsed hold never blocks staff (best-effort, never throws).
    await sweepTenantHolds(ctx.tenant.id)

    const result = await withUser(ctx.user.id, (tx) =>
      correctWalkinEndTimeCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, v),
    )

    revalidatePath('/dashboard/bookings')
    return result
  } catch (e) {
    // 23P01: a LATER end would now overlap another booking on this device
    // (an earlier end can never trigger it).
    const pg = pgError(e)
    if (pg?.code === '23P01') {
      return { error: 'Can’t move the end time that late — this device has another booking starting soon.' }
    }
    return fail(e)
  }
}

/**
 * M25 #2 — undo an accidental walk-in checkout. Same gate as
 * starting/checking out/extending a walk-in; reopenWalkinCore's own guards
 * (must actually be checked out, no live invoice, and — open-tab only — no
 * later booking on the resource) are what actually keeps this safe,
 * enforced regardless of role.
 */
export async function reopenWalkin(bookingId: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant') {
      throw new AuthError(WALKIN_INDUSTRY_ERROR)
    }
    if (!canManageWalkins(ctx.role)) {
      throw new AuthError('You do not have permission to reopen a walk-in.')
    }
    await withUser(ctx.user.id, (tx) =>
      reopenWalkinCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, bookingId),
    )
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/sessions')
    return {}
  } catch (e) {
    return fail(e)
  }
}

export type ActiveWalkinAlarmRow = {
  bookingId: string
  resourceName: string
  customerName: string | null
  customerPhone: string | null
  billingMode: 'open_tab' | 'timed'
  endsAt: string | null
  slotTotal: string
  /** Minutes before endsAt the heads-up should fire — bookings.warning_minutes. */
  warningMinutes: number
}

/**
 * Bare-bones active-walk-in read for the top bar's global time's-up alarm —
 * polled from every page, not just /sessions, so the alarm fires wherever
 * staff happen to be. Fails soft to an empty list (never throws) since a
 * background poll erroring out is noise, not something a toast should
 * surface; the gate itself matches every other walk-in action, just quiet
 * instead of returning `{ error }`.
 */
export async function listActiveWalkinsForAlarm(branchId: string): Promise<{ sessions: ActiveWalkinAlarmRow[] }> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry === 'restaurant' || !canManageWalkins(ctx.role)) {
      return { sessions: [] }
    }
    const rows = await listActiveWalkins(ctx, branchId)
    return {
      sessions: rows.map((w) => ({
        bookingId: w.bookingId,
        resourceName: w.resourceName,
        customerName: w.customerName,
        customerPhone: w.customerPhone,
        billingMode: w.billingMode,
        endsAt: w.endsAt ? w.endsAt.toISOString() : null,
        slotTotal: w.slotTotal,
        warningMinutes: w.warningMinutes,
      })),
    }
  } catch {
    return { sessions: [] }
  }
}

const seatTableInput = z.object({
  branchId: z.string().uuid(),
  resourceId: z.string().uuid(),
  coverCount: z.coerce.number().int().positive('Guest count must be at least 1.'),
  customerName: z.string().trim().optional(),
  customerPhone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || isValidPhone(v), 'Enter a valid 10-digit phone number.'),
  notes: z.string().trim().optional(),
  // M20: seat although a reservation is about to start at this table.
  overrideReservation: z.boolean().optional(),
})

/**
 * Seat a walk-in party at a table (M17 #1) — the restaurant-only sibling of
 * createBooking. Gated at the action layer, not just by hiding the UI: a
 * non-restaurant tenant that somehow reaches this action (a stale tab, a
 * replayed request) gets rejected here regardless of what the client sent,
 * per the epic's "industry-gated" rule.
 */
export async function seatTable(input: z.input<typeof seatTableInput>): Promise<CreateResult> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Table service is not enabled for this business.')
    }
    const v = seatTableInput.parse(input)
    assertCanOverride(ctx.role, v.overrideReservation)
    // An expired unpaid online hold still occupies its slot until swept; release it
    // here so a lapsed hold never blocks staff (best-effort, never throws).
    await sweepTenantHolds(ctx.tenant.id)

    const result = await withUser(ctx.user.id, (tx) =>
      seatTableSessionCore(
        tx,
        { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId },
        v,
      ),
    )

    dispatchBookingMessage(result.id, 'confirmed')
    revalidatePath('/dashboard/floor')
    return { bookingId: result.id, bookingNumber: result.bookingNumber }
  } catch (e) {
    // M20: the one failure the floor answers with a "seat anyway" button.
    if (e instanceof ReservationConflictError) return { error: e.message, reservationConflict: true }
    return fail(e)
  }
}

/**
 * Flag a table session's bill as requested (M17 #2) — the floor map's
 * "bill_requested" status has no other signal to derive it from (see
 * lib/booking/table-status.ts), so this just stamps the timestamp.
 * Industry-gated like seatTable: the column only means anything for a
 * table session, but the gate is enforced here, not assumed from the column
 * being unused elsewhere. requestBillCore itself re-validates that this is
 * still an active (checked_in) table session before writing — same
 * lockTableSession check transferTable/mergeTables/splitTable get, so a
 * stale/cancelled/timed booking can't have the flag stamped on it.
 */
export async function requestBill(bookingId: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Table service is not enabled for this business.')
    }
    await withUser(ctx.user.id, (tx) => requestBillCore(tx, { tenantId: ctx.tenant.id }, bookingId))
    revalidatePath('/dashboard/floor')
    return {}
  } catch (e) {
    return fail(e)
  }
}

const transferTableInput = z.object({
  bookingId: z.string().uuid(),
  targetResourceId: z.string().uuid(),
  overrideReservation: z.boolean().optional(),
})

/** Move a table session to a different table (M17 #5) — its orders follow
 *  automatically since they key off the booking, not the table. */
export async function transferTable(input: z.input<typeof transferTableInput>): Promise<Result> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Table service is not enabled for this business.')
    }
    const v = transferTableInput.parse(input)
    assertCanOverride(ctx.role, v.overrideReservation)
    await withUser(ctx.user.id, (tx) =>
      transferTableCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, v),
    )
    revalidatePath('/dashboard/floor')
    return {}
  } catch (e) {
    if (e instanceof ReservationConflictError) return { error: e.message, reservationConflict: true }
    return fail(e)
  }
}

const mergeTablesInput = z.object({
  intoBookingId: z.string().uuid(),
  fromBookingId: z.string().uuid(),
})

/** Fold one table session into another (M17 #5) — every open order from
 *  "from" moves onto "into", cover counts sum, "from" closes and its table
 *  frees up. */
export async function mergeTables(input: z.input<typeof mergeTablesInput>): Promise<Result> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Table service is not enabled for this business.')
    }
    const v = mergeTablesInput.parse(input)
    await withUser(ctx.user.id, (tx) =>
      mergeTablesCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, v),
    )
    revalidatePath('/dashboard/floor')
    return {}
  } catch (e) {
    return fail(e)
  }
}

const splitTableInput = z.object({
  sourceBookingId: z.string().uuid(),
  targetResourceId: z.string().uuid(),
  orderIds: z.array(z.string().uuid()),
  coverCount: z.coerce.number().int().positive('Guest count must be at least 1.'),
  overrideReservation: z.boolean().optional(),
})

/** Split a subset of a table session's open orders onto a brand-new session
 *  on a different, currently free table (M17 #5) — a second, separate tab
 *  for the same visit. */
export async function splitTable(input: z.input<typeof splitTableInput>): Promise<CreateResult> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Table service is not enabled for this business.')
    }
    const v = splitTableInput.parse(input)
    assertCanOverride(ctx.role, v.overrideReservation)
    // An expired unpaid online hold still occupies its slot until swept; release it
    // here so a lapsed hold never blocks staff (best-effort, never throws).
    await sweepTenantHolds(ctx.tenant.id)
    const result = await withUser(ctx.user.id, (tx) =>
      splitTableCore(tx, { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId }, v),
    )
    revalidatePath('/dashboard/floor')
    return { bookingId: result.id, bookingNumber: result.bookingNumber }
  } catch (e) {
    if (e instanceof ReservationConflictError) return { error: e.message, reservationConflict: true }
    return fail(e)
  }
}

type CustomerLookupResult = { found: boolean; name: string | null }

/**
 * Phone-first walk-in flow: staff enter the phone before the name, and if
 * that number already has a customer profile we skip asking for the name at
 * all. Safe to return the stored name here (unlike the public booking site's
 * lookupPublicCustomerByPhone) — the caller is an authenticated staff member
 * who can already see this in the customer directory.
 */
export async function lookupCustomerByPhone(phone: string): Promise<CustomerLookupResult> {
  try {
    const ctx = await requireContext()
    if (!isValidPhone(phone)) return { found: false, name: null }
    const customer = await withUser(ctx.user.id, (tx) => findCustomerByRawPhone(tx, ctx.tenant.id, phone))
    return { found: Boolean(customer), name: customer?.name ?? null }
  } catch {
    return { found: false, name: null }
  }
}

type BookingStatus = 'pending_payment' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'no_show'

/**
 * Server action: transition a booking's status, gating 'completed' on a
 * fully-paid bill, refusing 'no_show' for a walk-in (M21 #8 QA pass — see
 * below), cancelling its open orders on 'cancelled', and (M26 #6, gaming_cafe
 * only) raising depositReviewRequired on 'cancelled' if the booking is
 * holding an unconsumed cash advance — see below.
 *
 * `reason` is required for 'cancelled' — re-checked at runtime below (not
 * just in the UI), since this action is the only path (staff or otherwise)
 * that can write the status. Ignored for every other transition. The
 * conditional rest tuple below encodes that same requirement at the type
 * level: calling with the literal 'cancelled' won't compile without a
 * reason, while a caller holding a broader BookingStatus value (not
 * narrowed to a single literal) still gets the optional form, since the
 * runtime check is what actually guards that case.
 */
export async function setBookingStatus<S extends BookingStatus>(
  id: string,
  status: S,
  ...args: S extends 'cancelled' ? [reason: string] : [reason?: string]
): Promise<Result> {
  const reason = args[0]
  try {
    const ctx = await requireContext()
    const now = new Date()
    const set: Partial<typeof bookings.$inferInsert> = { status }
    // Set below, inside the transaction, only when THIS call cancelled a booking
    // the customer had been told was confirmed.
    let notifyCancelled = false
    if (status === 'checked_in') set.checkedInAt = now
    else if (status === 'completed') set.completedAt = now
    else if (status === 'cancelled') {
      const trimmed = reason?.trim()
      if (!trimmed) return { error: 'Please provide a reason for cancelling this booking.' }
      set.cancelledAt = now
      set.cancellationReason = trimmed
    }

    await withUser(ctx.user.id, async (tx) => {
      // 'pending_payment' is owned by createBookingCore (create) and the Razorpay webhook
      // (confirm); a staff action must never put a booking INTO it — it would have no
      // hold expiry, so nothing would ever release or confirm it.
      if ((status as string) === 'pending_payment') {
        throw new BookingError('A booking cannot be put back into awaiting payment.')
      }
      // M36 #3: an unpaid online booking is held, not confirmed — staff can
      // cancel it (to free the slot) but cannot check it in, complete it or
      // mark it no-show until the webhook confirms the payment.
      const [before] = await tx
        .select({ status: bookings.status })
        .from(bookings)
        .where(and(eq(bookings.id, id), eq(bookings.tenantId, ctx.tenant.id)))
        .limit(1)
      if (!before) throw new BookingError('Booking not found.')
      if (status !== 'cancelled') {
        if (before.status === 'pending_payment') {
          throw new BookingError('This booking is awaiting the customer’s online payment — it can only be cancelled until the payment arrives.')
        }
      }

      // M20: an unseated table reservation has no table session yet, so a bare
      // status flip would leave a checked-in booking with no table. Seating
      // (seatReservation) is the only way to check one in.
      if (status === 'checked_in') {
        const [res] = await tx
          .select({ reservedFor: bookings.reservedFor, resourceId: bookings.resourceId })
          .from(bookings)
          .where(and(eq(bookings.id, id), eq(bookings.tenantId, ctx.tenant.id)))
          .limit(1)
        if (res?.reservedFor && !res.resourceId) {
          throw new BookingError('A table reservation is checked in by seating the party — use Seat on the Reservations page.')
        }
      }

      if (status === 'completed') {
        await assertBookingFullyPaid(tx, ctx.tenant.id, id)
      }

      if (status === 'no_show') {
        // A walk-in is born already `checked_in` (startWalkinCore) — the
        // customer is physically present the moment the booking exists, so
        // "didn't show up" cannot apply. The UI never offers this either
        // (BookingsView's No-show button only shows for a 'confirmed'
        // booking, which a walk-in never is), but hiding a button is
        // convenience, never a guard — the action refuses it too.
        const [row] = await tx
          .select({ channel: bookings.channel })
          .from(bookings)
          .where(and(eq(bookings.id, id), eq(bookings.tenantId, ctx.tenant.id)))
          .limit(1)
        if (row?.channel === 'walkin') {
          throw new BookingError('A walk-in cannot be marked no-show — it is already checked in.')
        }
      }

      // Cancel serialises with the Razorpay webhook on the booking row. The
      // webhook takes this same FOR UPDATE before it settles an intent and moves
      // pending_payment -> confirmed, so a cancel that raced it waits, then reads
      // the COMMITTED status and intents below instead of overwriting `confirmed`
      // with a stale view (paid intent + cancelled booking + no refund flag).
      // bookings_rw lets every active member lock the row (FOR UPDATE needs the
      // UPDATE policy). Already cancelled -> nothing to do: leave the original
      // cancelled_at / reason / refund flag untouched.
      if (status === 'cancelled') {
        const [locked] = await tx
          .select({ status: bookings.status })
          .from(bookings)
          .where(and(eq(bookings.id, id), eq(bookings.tenantId, ctx.tenant.id)))
          .for('update')
          .limit(1)
        if (locked?.status === 'cancelled') return
        // An unpaid online hold was never confirmed to the customer: nothing to retract.
        notifyCancelled = locked?.status !== 'pending_payment'

        // A live (non-void) invoice means the booking has been billed, usually
        // paid. Cancelling it would leave a live invoice for a booking that never
        // happened, so refuse and send staff to the refund -> void flow, which is
        // manager-only and audited on its own (lib/actions/refunds.ts).
        if (await findLiveBilling(tx, ctx.tenant.id, id)) {
          throw new BookingError(
            'This booking has a bill. Refund its payments and void the invoice first, then cancel the booking.',
          )
        }


        // A paid online deposit is money the venue now owes back, whatever the
        // industry or amount — same flag the customer portal cancel raises
        // (lib/portal/cancel.ts). Over-flagging is safe; under-flagging is not.
        const [paid] = await tx
          .select({ id: paymentIntents.id })
          .from(paymentIntents)
          .where(
            and(
              eq(paymentIntents.tenantId, ctx.tenant.id),
              eq(paymentIntents.bookingId, id),
              eq(paymentIntents.purpose, 'booking_deposit'),
              eq(paymentIntents.status, 'paid'),
            ),
          )
          .limit(1)
        if (paid) set.depositReviewRequired = true

        // Cancelling a booking that holds the customer's money (an online deposit
        // or a cash/card/UPI advance) commits the venue to a refund, so it is a
        // manager decision — a cashier cannot walk a paid booking away.
        if (!isManager(ctx.role) && (paid || (await advancePaidTotal(tx, ctx.tenant.id, id)) > 0)) {
          throw new BookingError('Only a manager can cancel a booking that has been paid for.')
        }
      }

      // M26 #6: mirror the online-deposit safety net (lib/portal/cancel.ts's
      // `depositReviewRequired: eligibility.hasDeposit`) for a gaming-cafe
      // cash advance. An advance already folded into an invoice
      // (invoice_id set on its ledger row, M30) is accounted for on a real payment record,
      // not orphaned by this cancellation, so it does not raise the flag —
      // same reasoning unbilledAdvanceCheck (lib/booking/service.ts, M26 #3)
      // uses for the completion gate. Reuses the same column the customer
      // portal already reads rather than inventing a parallel one: the staff
      // action in both cases is identical ("go refund this customer
      // manually"). No effect on any other industry or a booking with no advance
      // booking.
      if (status === 'cancelled' && ctx.tenant.industry === 'gaming_cafe') {
        // M30 #4: any tender still unconsumed (invoice_id null) — more
        // precise than the old booking-level flag: a tender already applied
        // to an invoice never re-raises the review, even if that invoice was
        // later voided and the booking re-billed.
        if (await hasUnconsumedAdvance(tx, ctx.tenant.id, id)) {
          set.depositReviewRequired = true
        }
      }

      await tx.update(bookings).set(set).where(and(eq(bookings.id, id), eq(bookings.tenantId, ctx.tenant.id)))

      await writeAudit(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, {
        action: `booking.${status}`,
        entityType: 'booking',
        entityId: id,
        before: { status: before?.status ?? null },
        after: {
          status,
          ...(status === 'cancelled'
            ? { reason: set.cancellationReason, deposit_review_required: set.depositReviewRequired ?? false }
            : {}),
        },
      })

      // Cancelling a booking must not leave the kitchen cooking for it, or a
      // food order sitting there waiting to be billed for a booking that
      // never happened — same transaction, so the booking and its orders
      // cancel together or not at all.
      if (status === 'cancelled') {
        await cancelOpenOrdersForBooking(tx, { tenantId: ctx.tenant.id }, id)
      }
    })
    if (notifyCancelled) dispatchBookingMessage(id, 'cancelled')
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/kitchen')
    revalidatePath('/dashboard/floor')
    return {}
  } catch (e) {
    return fail(e)
  }
}

/** Server action: cancel a booking (thin wrapper over setBookingStatus). */
export async function cancelBooking(id: string, reason: string): Promise<Result> {
  return setBookingStatus(id, 'cancelled', reason)
}

/**
 * M25 #1 — revert an accidental check-in. Same access as check-in itself
 * (requireContext only, no manager gate) — undoCheckInCore's own guards
 * (must currently be checked_in, no live invoice) are the actual safety
 * net, enforced regardless of role.
 */
export async function undoCheckIn(id: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    await withUser(ctx.user.id, (tx) =>
      undoCheckInCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, id),
    )
    revalidatePath('/dashboard/bookings')
    return {}
  } catch (e) {
    return fail(e)
  }
}

const CONFIRMATION_TOKEN_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** A scanned QR encodes the full confirmation URL; a keyboard-wedge scanner
 * or manual paste might supply just the bare token. Either way, the
 * confirmation_token is the only UUID in the string. */
function extractConfirmationToken(raw: string): string | null {
  const match = raw.match(CONFIRMATION_TOKEN_RE)
  return match ? match[0].toLowerCase() : null
}

export type CheckInResult = Result & {
  booking?: {
    bookingNumber: string
    customerName: string | null
    resourceName: string | null
    startsAt: string | null
    alreadyCheckedIn: boolean
  }
}

/* ── Reschedule ──────────────────────────────────────────────────────────── */

const rescheduleInput = z.object({
  bookingId: z.string().uuid(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  /** The slot start the dialog loaded; a mismatch means the booking changed underneath. */
  expectedStartsAt: z.string().datetime(),
  reason: z.string().trim().min(1, 'Give a reason for the change.').max(500),
  /** Allow a window outside working hours / off the step grid (audited with the reason). */
  allowOffGrid: z.boolean().optional(),
})

const quoteInput = rescheduleInput.omit({ reason: true })

export type RescheduleContext = {
  error?: string
  bookingId?: string
  bookingNumber?: string
  status?: 'confirmed' | 'checked_in'
  branchId?: string
  resourceId?: string
  resourceName?: string
  startsAt?: string
  endsAt?: string
  total?: string
  timeZone?: string
  today?: string
  maxAdvanceDays?: number
  slotMinutes?: number
  /** No real provider is wired in yet (lib/notifications/provider.ts) — the dialog
   *  must not promise a text that will actually just no-op. */
  smsConfigured?: boolean
}

/** What the Reschedule dialog needs to open. Eligibility is re-decided by the quote and the save. */
export async function getRescheduleContext(bookingId: string): Promise<RescheduleContext> {
  try {
    const ctx = await requireManager()
    const id = z.string().uuid().parse(bookingId)
    const row = await withUser(ctx.user.id, async (tx) => {
      const [b] = await tx
        .select({
          id: bookings.id,
          bookingNumber: bookings.bookingNumber,
          status: bookings.status,
          branchId: bookings.branchId,
          total: bookings.total,
          channel: bookings.channel,
          backdated: bookings.backdated,
          reservedFor: bookings.reservedFor,
          tableResourceId: bookings.resourceId,
        })
        .from(bookings)
        .where(and(eq(bookings.id, id), eq(bookings.tenantId, ctx.tenant.id)))
        .limit(1)
      if (!b) return null
      const slots = await tx
        .select({
          resourceId: bookingSlots.resourceId,
          resourceName: bookingSlots.resourceName,
          startsAt: bookingSlots.startsAt,
          endsAt: bookingSlots.endsAt,
        })
        .from(bookingSlots)
        .where(and(eq(bookingSlots.bookingId, id), eq(bookingSlots.tenantId, ctx.tenant.id), eq(bookingSlots.active, true)))
      return { b, slots }
    })
    if (!row) return { error: 'Booking not found.' }
    const { b, slots } = row
    if (b.status !== 'confirmed' && b.status !== 'checked_in') {
      return { error: 'Only an upcoming or in-progress booking can be rescheduled.' }
    }
    if (b.channel === 'walkin') {
      return { error: 'A walk-in cannot be rescheduled - use Extend or Correct end time instead.' }
    }
    if (b.backdated) return { error: 'A late-entered booking cannot be rescheduled.' }
    if (b.reservedFor || b.tableResourceId) {
      return { error: 'A table reservation can’t be rescheduled here - cancel it and book a new one.' }
    }
    if (slots.length !== 1 || slots[0].endsAt === null) {
      return { error: 'Only a booking with a single time slot can be rescheduled for now.' }
    }
    const [maxAdvanceDays, slotMinutes] = await Promise.all([maxAdvanceDaysOrDefault(ctx), slotStepOrDefault(ctx)])
    return {
      bookingId: b.id,
      bookingNumber: b.bookingNumber,
      status: b.status,
      branchId: b.branchId,
      resourceId: slots[0].resourceId,
      resourceName: slots[0].resourceName ?? undefined,
      startsAt: slots[0].startsAt.toISOString(),
      endsAt: slots[0].endsAt.toISOString(),
      total: b.total,
      timeZone: ctx.tenant.timezone,
      today: todayInZone(ctx.tenant.timezone),
      maxAdvanceDays,
      slotMinutes,
      smsConfigured: getConfiguredProvider() !== null,
    }
  } catch (e) {
    return fail(e)
  }
}

export type RescheduleQuote = {
  error?: string
  oldTotal?: string
  newTotal?: string
  /** newTotal - oldTotal, 2dp; negative when the booking gets cheaper. */
  difference?: string
  needsRefundReview?: boolean
  /** The fixed discount would exceed the new price, so it is reduced to `newDiscount`. */
  discountClamped?: boolean
  newDiscount?: string
}

/** Read-only: validate the proposed window and price it, without writing anything. */
export async function quoteReschedule(raw: z.input<typeof quoteInput>): Promise<RescheduleQuote> {
  try {
    const ctx = await requireManager()
    const v = quoteInput.parse(raw)
    const plan = await withUser(ctx.user.id, (tx) =>
      planReschedule(
        tx,
        { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone },
        {
          bookingId: v.bookingId,
          newStartsAt: new Date(v.startsAt),
          newEndsAt: new Date(v.endsAt),
          expectedStartsAt: new Date(v.expectedStartsAt),
          allowOffGrid: v.allowOffGrid,
        },
        { lock: false },
      ),
    )
    return {
      oldTotal: plan.oldTotal.toFixed(2),
      newTotal: plan.newTotal.toFixed(2),
      difference: (plan.newTotal - plan.oldTotal).toFixed(2),
      needsRefundReview: plan.needsRefundReview,
      discountClamped: plan.discountClamped,
      newDiscount: plan.newDiscount.toFixed(2),
    }
  } catch (e) {
    return fail(e)
  }
}

/**
 * Move a booking to a new window. Owners and managers only: it re-prices the
 * booking and can leave money to refund, and RLS is tenant-wide so this check is
 * the only role gate. The server also re-validates everything (status, bill, grid, hours, window, overlap) and audits
 * the change; hiding the button is convenience, not authorization.
 */
export async function rescheduleBooking(raw: z.input<typeof rescheduleInput>): Promise<Result & { newTotal?: string }> {
  try {
    const ctx = await requireManager()
    const v = rescheduleInput.parse(raw)
    const plan = await withUser(ctx.user.id, (tx) =>
      rescheduleBookingCore(
        tx,
        { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId },
        {
          bookingId: v.bookingId,
          newStartsAt: new Date(v.startsAt),
          newEndsAt: new Date(v.endsAt),
          expectedStartsAt: new Date(v.expectedStartsAt),
          reason: v.reason,
          allowOffGrid: v.allowOffGrid,
        },
      ),
    )
    // After commit, best-effort: a failed text must never undo the move. An
    // end-only change (duration edited while checked_in) is still a reschedule
    // the customer should hear about, not just a start-time move.
    if (plan.oldStartsAt.getTime() !== plan.newStartsAt.getTime() || plan.oldEndsAt.getTime() !== plan.newEndsAt.getTime()) {
      await sendBookingRescheduledNotification(ctx.tenant.id, plan.bookingId, {
        oldStartsAt: plan.oldStartsAt,
        newStartsAt: plan.newStartsAt,
        newEndsAt: plan.newEndsAt,
        timeZone: ctx.tenant.timezone,
      })
    }
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/sessions')
    revalidatePath('/dashboard/floor')
    return { newTotal: plan.newTotal.toFixed(2) }
  } catch (e) {
    return fail(e)
  }
}

/**
 * Staff check-in scan (components/bookings/ScanCheckIn.tsx): resolves a
 * booking by its confirmation_token — never by bookingNumber, same
 * unguessable-identifier rule as the public confirmation page (see
 * 0026_booking_confirmation_token.sql) — and transitions it to checked_in,
 * the same status write setBookingStatus above does.
 */
export async function checkInBookingByToken(raw: string): Promise<CheckInResult> {
  try {
    const ctx = await requireContext()
    const token = extractConfirmationToken(raw)
    if (!token) return { error: "That doesn't look like a booking QR code." }

    const result = await withUser(ctx.user.id, async (tx) => {
      const [row] = await tx
        .select({
          id: bookings.id,
          bookingNumber: bookings.bookingNumber,
          customerName: bookings.customerName,
          status: bookings.status,
          reservedFor: bookings.reservedFor,
          resourceId: bookings.resourceId,
        })
        .from(bookings)
        .where(and(eq(bookings.tenantId, ctx.tenant.id), eq(bookings.confirmationToken, token)))
        .limit(1)
      if (!row) return null

      const [slot] = await tx
        .select({ resourceName: bookingSlots.resourceName, startsAt: bookingSlots.startsAt })
        .from(bookingSlots)
        .where(and(eq(bookingSlots.tenantId, ctx.tenant.id), eq(bookingSlots.bookingId, row.id)))
        .orderBy(bookingSlots.startsAt)
        .limit(1)

      if (row.status === 'checked_in') {
        return { row, slot, alreadyCheckedIn: true }
      }
      // A table reservation is not an ordinary booking: checking it in must seat the
      // party (its slot goes, the table session starts) exactly as the staff action
      // does. A bare status flip left a checked-in reservation with no table session
      // and a live slot — one that could be neither seated, cancelled nor lapsed.
      // A late arrival (no_show) is seated the same way.
      if (row.reservedFor && !row.resourceId && (row.status === 'confirmed' || row.status === 'no_show')) {
        await seatReservationCore(
          tx,
          { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId },
          { bookingId: row.id },
        )
        return { row, slot, alreadyCheckedIn: false }
      }

      if (row.status !== 'confirmed') {
        throw new BookingError(`This booking is ${row.status.replace('_', ' ')} — it can't be checked in.`)
      }

      await tx
        .update(bookings)
        .set({ status: 'checked_in', checkedInAt: new Date() })
        .where(and(eq(bookings.id, row.id), eq(bookings.tenantId, ctx.tenant.id)))

      return { row, slot, alreadyCheckedIn: false }
    })

    if (!result) return { error: 'No booking found for that code.' }

    revalidatePath('/dashboard/bookings')
    return {
      booking: {
        bookingNumber: result.row.bookingNumber,
        customerName: result.row.customerName,
        resourceName: result.slot?.resourceName ?? null,
        startsAt: result.slot?.startsAt.toISOString() ?? null,
        alreadyCheckedIn: result.alreadyCheckedIn,
      },
    }
  } catch (e) {
    return fail(e)
  }
}
