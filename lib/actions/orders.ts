'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { withUser } from '@/db'
import { requireContext, requireManager, AuthError } from '@/lib/auth/guard'
import type { KotOrderRef } from '@/lib/kots/service'
import { sendOrderReadyNotification } from '@/lib/notifications/service'
import { canManageIncomingOrders } from '@/lib/auth/roles'
import {
  OrderError,
  createOrderCore,
  findOrderByIdempotencyKey,
  cancelOrderCore,
  acceptOrderCore,
  rejectOrderCore,
  requestVoidOrderItemCore,
  decideVoidRequestCore,
  editOrderItemQuantityCore,
  removeOrderItemCore,
  MAX_SEAT_NO,
} from '@/lib/orders/service'
import { zodErrorMessage, pgError } from '@/lib/utils/errors'

type CreateResult = { error?: string; orderId?: string; orderNumber?: string }
type Result = { error?: string }

function fail(e: unknown): { error: string } {
  if (e instanceof AuthError || e instanceof OrderError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  return { error: e instanceof Error ? e.message : 'Something went wrong.' }
}

const createInput = z.object({
  branchId: z.string().uuid(),
  bookingId: z.string().uuid().optional(),
  /**
   * Idempotency (migration 0065) — generated once by TakeOrderDialog per
   * take-order attempt and reused verbatim on any retry of that SAME attempt
   * (a network retry, or an impatient double-tap on "Place order"). Lets
   * createOrderCore recognise a retry and hand back the original order
   * instead of creating — and cooking — a second one.
   */
  idempotencyKey: z.string().trim().min(8).max(128),
  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        qty: z.coerce.number().int().min(1),
        specialInstructions: z.string().trim().max(300).optional(),
        // Structured choices (M17 #8) — see CreateOrderItemInput's doc
        // comment (lib/orders/service.ts) for what createOrderCore does
        // with these.
        modifierOptionIds: z.array(z.string().uuid()).optional(),
        // Seat/guest tagging (migration 0088, M18 #1) — see
        // CreateOrderItemInput's doc comment for why this is unbounded
        // against cover_count here. The upper bound matches MAX_SEAT_NO —
        // order_items.seat_no's actual smallint range in Postgres — so an
        // oversized value is refused here with a clear message instead of
        // reaching the INSERT and failing on the DB's own range check.
        seatNo: z.coerce.number().int().min(1).max(MAX_SEAT_NO, `Seat number cannot exceed ${MAX_SEAT_NO}.`).optional(),
        // Course firing (M19 #2) — validated against the tenant's own course
        // list in createOrderCore; refused outright if courses are off.
        course: z.coerce.number().int().min(1).max(6).optional(),
        hold: z.boolean().optional(),
      }),
    )
    .min(1, 'Add at least one item'),
})

/** Server action: place a food/drink order against a booking. */
export async function createOrder(input: z.input<typeof createInput>): Promise<CreateResult> {
  try {
    const ctx = await requireContext()
    const v = createInput.parse(input)

    const result = await withUser(ctx.user.id, (tx) =>
      createOrderCore(
        tx,
        { tenantId: ctx.tenant.id, timezone: ctx.tenant.timezone, membershipId: ctx.membershipId },
        v,
      ),
    )

    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/kitchen')
    return { orderId: result.id, orderNumber: result.orderNumber }
  } catch (e) {
    // Idempotency race: two requests with the same key both passed
    // createOrderCore's own pre-check and collided on
    // orders_tenant_idempotency_key — that transaction is already aborted,
    // so re-fetch the winner's order in a fresh one and return THAT, instead
    // of surfacing a raw conflict to whichever request lost the race.
    const { code, constraint } = pgError(e)
    if (code === '23505' && constraint === 'orders_tenant_idempotency_key') {
      try {
        const ctx = await requireContext()
        const v = createInput.parse(input)
        const existing = await withUser(ctx.user.id, (tx) =>
          findOrderByIdempotencyKey(tx, ctx.tenant.id, v.idempotencyKey),
        )
        if (existing) {
          revalidatePath('/dashboard/bookings')
          revalidatePath('/dashboard/kitchen')
          return { orderId: existing.id, orderNumber: existing.orderNumber }
        }
      } catch {
        // Fall through to the generic failure below.
      }
    }
    return fail(e)
  }
}

/**
 * Cancel a still-open order. Also cancels its kitchen ticket (unless already
 * served) — see cancelOrderCore for why.
 */
export async function cancelOrder(orderId: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    await withUser(ctx.user.id, (tx) => cancelOrderCore(tx, { tenantId: ctx.tenant.id }, orderId))
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/kitchen')
    return {}
  } catch (e) {
    return fail(e)
  }
}

/**
 * A removal/void that finished the kitchen ticket is a "ready" just like a bump,
 * so the customer gets the same notification. Best-effort, in its own
 * transaction AFTER the change committed — a notification hiccup must never fail
 * (or roll back) the removal. The ref is only set when that call moved the ticket
 * to ready, so this fires once per ready.
 */
async function notifyKotReady(userId: string, tenantId: string, ref: KotOrderRef | null | undefined): Promise<void> {
  if (!ref) return
  try {
    await withUser(userId, (tx) => sendOrderReadyNotification(tx, { tenantId }, ref))
  } catch (e) {
    console.error('[orders] order-ready notification failed:', e instanceof Error ? e.message : e)
  }
}

const editOrderItemQuantityInput = z.object({
  orderItemId: z.string().uuid(),
  newQty: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce.number().int().min(0),
  ),
})

type OrderLineCorrectionResult = Result & { removed?: boolean }

/**
 * M25 #3 — correct an order line's quantity in place (or remove it, for
 * newQty 0) on a still-open order. Deliberately NOT the void/comp mechanism
 * (requestVoidOrderItem below) — no reason, no manager routing, and
 * available to every industry, not restaurant-gated: this is a plain
 * data-entry fix ("added 3 instead of 2"), the one line correction gaming
 * has never had. Same minimal access as placing/cancelling an order
 * (requireContext only) — editOrderItemQuantityCore's own reuse of
 * lockActiveOrderItem is what actually blocks it once the order is billed.
 */
export async function editOrderItemQuantity(
  input: z.input<typeof editOrderItemQuantityInput>,
): Promise<OrderLineCorrectionResult> {
  try {
    const ctx = await requireContext()
    const v = editOrderItemQuantityInput.parse(input)
    const result = await withUser(ctx.user.id, (tx) =>
      editOrderItemQuantityCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, v),
    )
    await notifyKotReady(ctx.user.id, ctx.tenant.id, result.kotReady)
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/kitchen')
    return { removed: result.removed }
  } catch (e) {
    return fail(e)
  }
}

/** M25 #3 — remove one order line outright. Same access/guards as editOrderItemQuantity. */
export async function removeOrderItem(orderItemId: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    const result = await withUser(ctx.user.id, (tx) =>
      removeOrderItemCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, { orderItemId }),
    )
    await notifyKotReady(ctx.user.id, ctx.tenant.id, result.kotReady)
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/kitchen')
    return {}
  } catch (e) {
    return fail(e)
  }
}

/**
 * Accept a pending online order — moves it into the normal kitchen flow (its
 * KOT starts showing up on /kitchen). Front-of-house roles only; kitchen
 * staff act once an order is already accepted, not before.
 */
export async function acceptOnlineOrder(orderId: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    if (!canManageIncomingOrders(ctx.role)) {
      throw new AuthError('Only front-of-house staff, managers and owners can accept online orders.')
    }
    await withUser(ctx.user.id, (tx) => acceptOrderCore(tx, { tenantId: ctx.tenant.id }, orderId))
    revalidatePath('/dashboard/orders/incoming')
    revalidatePath('/dashboard/kitchen')
    return {}
  } catch (e) {
    return fail(e)
  }
}

/**
 * Reject a pending online order — cancels the order and its kitchen ticket,
 * recording why. Same role gate as acceptOnlineOrder.
 */
export async function rejectOnlineOrder(orderId: string, reason: string): Promise<Result> {
  try {
    const ctx = await requireContext()
    if (!canManageIncomingOrders(ctx.role)) {
      throw new AuthError('Only front-of-house staff, managers and owners can reject online orders.')
    }
    const trimmed = reason.trim()
    if (!trimmed) throw new OrderError('A reason is required to reject an order.')
    await withUser(ctx.user.id, (tx) => rejectOrderCore(tx, { tenantId: ctx.tenant.id }, orderId, trimmed))
    revalidatePath('/dashboard/orders/incoming')
    revalidatePath('/dashboard/kitchen')
    return {}
  } catch (e) {
    return fail(e)
  }
}

const requestVoidOrderItemInput = z.object({
  orderItemId: z.string().uuid(),
  mode: z.enum(['void', 'comp']),
  reason: z.string().trim().min(1, 'A reason is required.'),
})

type VoidRequestResultDTO = Result & { status?: 'pending' | 'approved' }

/**
 * Raise a void/comp request on one line of an open order — front-of-house
 * roles and up (same gate as accept/reject online orders); money actually
 * coming off the tab still requires a manager, but the REQUEST itself is a
 * waiter's job. See requestVoidOrderItemCore (lib/orders/service.ts): a
 * manager/owner raising their own request is applied immediately in the same
 * transaction, so `status` comes back 'approved' for them and 'pending' for
 * everyone else — decideVoidRequest below is what a manager then uses to
 * approve or reject someone else's.
 */
export async function requestVoidOrderItem(
  input: z.input<typeof requestVoidOrderItemInput>,
): Promise<VoidRequestResultDTO> {
  try {
    const ctx = await requireContext()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Void/comp is only available for restaurant tenants.')
    }
    if (!canManageIncomingOrders(ctx.role)) {
      throw new AuthError('Only front-of-house staff, managers and owners can request a void or comp.')
    }
    const v = requestVoidOrderItemInput.parse(input)
    const result = await withUser(ctx.user.id, (tx) =>
      requestVoidOrderItemCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId, role: ctx.role }, v),
    )
    await notifyKotReady(ctx.user.id, ctx.tenant.id, result.kotReady)
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/floor')
    if (result.status === 'approved') revalidatePath('/dashboard/kitchen')
    else revalidatePath('/dashboard/orders/void-requests')
    return { status: result.status }
  } catch (e) {
    return fail(e)
  }
}

const decideVoidRequestInput = z.object({
  requestId: z.string().uuid(),
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().optional(),
})

/**
 * Approve or reject a pending void/comp request — manager (or owner) only,
 * per lib/billing/refunds.ts's precedent that money coming off a tab is a
 * manager-gated, audited action, never a UI-only restriction. See
 * decideVoidRequestCore for what actually happens on approval: the line is
 * flagged, never deleted, excluded from billing, and reflected on the
 * kitchen ticket if that was the last active item on the order.
 */
export async function decideVoidRequest(input: z.input<typeof decideVoidRequestInput>): Promise<Result> {
  try {
    const ctx = await requireManager()
    if (ctx.tenant.industry !== 'restaurant') {
      throw new AuthError('Void/comp is only available for restaurant tenants.')
    }
    const v = decideVoidRequestInput.parse(input)
    const result = await withUser(ctx.user.id, (tx) =>
      decideVoidRequestCore(tx, { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }, v),
    )
    await notifyKotReady(ctx.user.id, ctx.tenant.id, result.kotReady)
    revalidatePath('/dashboard/bookings')
    revalidatePath('/dashboard/floor')
    revalidatePath('/dashboard/kitchen')
    revalidatePath('/dashboard/orders/void-requests')
    return {}
  } catch (e) {
    return fail(e)
  }
}
