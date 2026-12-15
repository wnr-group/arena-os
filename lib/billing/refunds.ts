/**
 * Refunds and voids — money going back, and bills being struck off.
 *
 * Both are manager-only, both are append-to-the-trail operations, and both take
 * a `tx` (like ./invoice.ts and ./payments.ts) so the caller supplies one
 * RLS-scoped transaction and every write here commits or rolls back together.
 *
 * They are deliberately SEPARATE operations. voidInvoiceRecord() never refunds
 * anything: a bill with money still in the till cannot be struck off, and the
 * manager must refund first. That keeps each movement of money its own
 * decision with its own audit row.
 */
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type * as schema from '@/db/schema'
import {
  auditLog,
  bookings,
  invoices,
  invoiceItems,
  orderItems,
  orders,
  payments,
  refunds,
  tenants,
} from '@/db/schema'
import { hasUnconsumedAdvance } from '@/lib/booking/advance-ledger'
import { summarizeOnlineAdvance } from '@/lib/payments/deposit-settlement'
import { paise } from './payments'
import { reverseLoyaltyForVoidedInvoice } from './loyalty'
import { releasePromoUse } from './promo'
import { reconcileInvoiceAfterRefund } from './refund-reconciliation'
import { restoreWalletOnRefund } from './wallet-payments'
import { round2 } from './pricing'

type Db = NodePgDatabase<typeof schema>

/** Refund/void rule violations the manager should see verbatim. */
export class RefundError extends Error {}

/** Only a captured payment is money that can come back out. */
export const REFUNDABLE_PAYMENT_STATUS = 'captured'

export type AuditActor = { tenantId: string; membershipId: string }

/**
 * Append one audit row.
 *
 * `tenant_id` and `actor_membership_id` come from the server-derived context
 * and the locked database row — never from the client. The table has only
 * select + insert policies and only select + insert grants, so this trail can
 * be added to and never rewritten.
 */
async function writeAudit(
  tx: Db,
  actor: AuditActor,
  entry: {
    action: string
    entityType: string
    entityId: string
    before: Record<string, unknown>
    after: Record<string, unknown>
  },
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId: actor.tenantId,
    actorMembershipId: actor.membershipId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    before: entry.before,
    after: entry.after,
  })
}

/** Rupees already refunded against one payment. Summed exactly, in Postgres. */
export async function refundedForPayment(
  tx: Db,
  tenantId: string,
  paymentId: string,
): Promise<number> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${refunds.amount}), 0)::text` })
    .from(refunds)
    .where(and(eq(refunds.tenantId, tenantId), eq(refunds.paymentId, paymentId)))
  return round2(Number(row?.total ?? 0))
}

/** Refunded totals for every payment on an invoice, keyed by payment id. */
export async function refundsByPayment(
  tx: Db,
  tenantId: string,
  invoiceId: string,
): Promise<Map<string, string>> {
  const rows = await tx.execute<{ payment_id: string; total: string }>(sql`
    select r.payment_id, sum(r.amount)::text as total
      from refunds r
      join payments p on p.id = r.payment_id and p.tenant_id = r.tenant_id
     where r.tenant_id = ${tenantId} and p.invoice_id = ${invoiceId}
     group by r.payment_id
  `)
  return new Map(rows.rows.map((r) => [r.payment_id, round2(Number(r.total)).toFixed(2)]))
}

/**
 * Money still held against an invoice: captured payments less what has been
 * refunded on them. A payment already marked 'refunded' contributes nothing.
 *
 * This — not the invoice's own status — is what decides whether a bill may be
 * voided, so a partially refunded payment (which stays 'captured') still blocks
 * the void for its remainder.
 */
export async function outstandingCapturedForInvoice(
  tx: Db,
  tenantId: string,
  invoiceId: string,
): Promise<number> {
  const result = await tx.execute<{ outstanding: string }>(sql`
    select coalesce(sum(p.amount - coalesce(r.total, 0)), 0)::text as outstanding
      from payments p
      left join (
        select payment_id, sum(amount) as total
          from refunds where tenant_id = ${tenantId}
         group by payment_id
      ) r on r.payment_id = p.id
     where p.tenant_id = ${tenantId}
       and p.invoice_id = ${invoiceId}
       and p.status = ${REFUNDABLE_PAYMENT_STATUS}
  `)
  return round2(Number(result.rows[0]?.outstanding ?? 0))
}

export type RecordRefundInput = { paymentId: string; amount: number; reason: string }

export type RecordedRefund = {
  refundId: string
  paymentId: string
  invoiceId: string
  bookingId: string | null
  refundedTotal: number
  remainingRefundable: number
  paymentStatus: string
  fullyRefunded: boolean
}

/**
 * Refund part or all of one captured payment.
 *
 * Opens on `SELECT … FOR UPDATE` against the payment. That lock is what stops
 * two managers over-refunding: the second transaction blocks until the first
 * commits and then re-reads a refunded total that already includes it, instead
 * of the stale figure it would otherwise sum. The invariant it protects is
 * `sum(refunds.amount) <= payments.amount`.
 */
export async function recordRefund(
  tx: Db,
  actor: AuditActor,
  input: RecordRefundInput,
): Promise<RecordedRefund> {
  // ── 1. lock the payment ───────────────────────────────────────────────────
  // RLS applies, so another tenant's payment id simply returns no row.
  const [payment] = await tx
    .select({
      id: payments.id,
      invoiceId: payments.invoiceId,
      amount: payments.amount,
      status: payments.status,
      method: payments.method,
      branchId: payments.branchId,
      collectedBy: payments.collectedBy,
    })
    .from(payments)
    .where(and(eq(payments.id, input.paymentId), eq(payments.tenantId, actor.tenantId)))
    .for('update')
    .limit(1)

  if (!payment) throw new RefundError('Payment not found.')

  // ── 2. is this money that can come back? ──────────────────────────────────
  if (payment.status === 'refunded') {
    throw new RefundError('Payment has already been fully refunded.')
  }
  if (payment.status !== REFUNDABLE_PAYMENT_STATUS) {
    // pending / failed money never reached the till, so it cannot leave it.
    throw new RefundError('Only a captured payment can be refunded.')
  }

  // ── 3. what is left to refund ─────────────────────────────────────────────
  // Read AFTER the lock, so it cannot go stale before the insert.
  const paymentAmount = round2(Number(payment.amount))
  const alreadyRefunded = await refundedForPayment(tx, actor.tenantId, payment.id)
  const refundable = round2(paymentAmount - alreadyRefunded)

  if (paise(refundable) <= 0) throw new RefundError('Payment has already been fully refunded.')

  const amount = round2(input.amount)
  if (paise(amount) <= 0) throw new RefundError('Enter a refund amount greater than zero.')

  // Compared in paise, never rupees. The amount is NOT silently trimmed to the
  // remainder — the manager re-enters an explicit figure.
  if (paise(alreadyRefunded) + paise(amount) > paise(paymentAmount)) {
    throw new RefundError(
      `Refund amount exceeds the remaining refundable amount. ${refundable.toFixed(2)} remains.`,
    )
  }

  const reason = input.reason.trim()
  if (!reason) throw new RefundError('A reason is required.')

  // ── 4. the refund ─────────────────────────────────────────────────────────
  const [refund] = await tx
    .insert(refunds)
    .values({
      tenantId: actor.tenantId,
      paymentId: payment.id,
      amount: amount.toFixed(2),
      reason,
      createdBy: actor.membershipId,
    })
    .returning({ id: refunds.id })

  // ── 4b. wallet restoration ────────────────────────────────────────────────
  // A wallet payment is money that came OUT of the ledger, so refunding it must
  // put the money BACK there rather than into the till. Without this a wallet
  // payment could be refunded financially while the customer's balance stayed
  // wrong — the exact inconsistency the ledger exists to prevent.
  //
  // In this transaction, so the refund and the credit cannot come apart. A
  // no-op for cash/card/UPI, which come back the way they went in.
  const walletRestored = await restoreWalletOnRefund(tx, actor.tenantId, {
    method: payment.method,
    invoiceId: payment.invoiceId,
    refundId: refund.id,
    amount,
    createdBy: actor.membershipId,
  })

  // ── 4c. undo what the payment caused ──────────────────────────────────────
  // Money going back must take its side effects with it: loyalty points earned
  // on this bill, wallet credit a refunded TOP-UP sold, and a membership whose
  // purchase is now fully refunded. Proportional for partial refunds, and
  // cumulative across several of them.
  //
  // In this transaction, so a refund can never exist without its reversal.
  const reconciliation = await reconcileInvoiceAfterRefund(
    tx,
    actor.tenantId,
    payment.invoiceId,
    refund.id,
  )

  // ── 5. payment status ─────────────────────────────────────────────────────
  // Only a FULL refund flips the status; a partial one leaves it 'captured',
  // because part of that tender is still money the business holds.
  const refundedTotal = round2(alreadyRefunded + amount)
  const fullyRefunded = paise(refundedTotal) >= paise(paymentAmount)
  const newStatus = fullyRefunded ? 'refunded' : payment.status

  if (fullyRefunded) {
    await tx
      .update(payments)
      .set({ status: 'refunded' })
      .where(and(eq(payments.id, payment.id), eq(payments.tenantId, actor.tenantId)))
  }

  // ── 6. the trail — same transaction, so it cannot drift from the money ────
  await writeAudit(tx, actor, {
    action: 'refund',
    entityType: 'payment',
    entityId: payment.id,
    before: {
      payment: { id: payment.id, status: payment.status, amount: paymentAmount.toFixed(2) },
      refunded_amount: alreadyRefunded.toFixed(2),
      remaining_refundable: refundable.toFixed(2),
    },
    after: {
      payment: { id: payment.id, status: newStatus, amount: paymentAmount.toFixed(2) },
      refunded_amount: refundedTotal.toFixed(2),
      remaining_refundable: round2(paymentAmount - refundedTotal).toFixed(2),
      refund: { id: refund.id, amount: amount.toFixed(2), method: payment.method },
      wallet_restored: walletRestored,
      loyalty_points_reversed: reconciliation.loyaltyPointsReversed,
      wallet_credit_reversed: reconciliation.walletCreditReversed.toFixed(2),
      membership_cancelled: reconciliation.membershipCancelled,
      reason,
    },
  })

  // For revalidating the pages this touches; read from the invoice, not sent.
  const [invoice] = await tx
    .select({ bookingId: invoices.bookingId })
    .from(invoices)
    .where(and(eq(invoices.id, payment.invoiceId), eq(invoices.tenantId, actor.tenantId)))
    .limit(1)

  if (invoice?.bookingId && paise(await outstandingCapturedForInvoice(tx, actor.tenantId, payment.invoiceId)) === 0) {
    await clearDepositReviewIfReturned(tx, actor, invoice.bookingId, { refundId: refund.id })
  }

  return {
    refundId: refund.id,
    paymentId: payment.id,
    invoiceId: payment.invoiceId,
    bookingId: invoice?.bookingId ?? null,
    refundedTotal,
    remainingRefundable: round2(paymentAmount - refundedTotal),
    paymentStatus: newStatus,
    fullyRefunded,
  }
}

/**
 * Voiding the LAST live invoice of a booking that auto-completed on payment
 * (completeBookingIfFullySettled — every non-restaurant vertical) would strand
 * it: billing only accepts confirmed/checked_in, and no un-complete action
 * exists. So put it back to the status it had before completion (checked_in if
 * it was ever checked in, else confirmed) and clear completed_at.
 *
 * Slots are NOT touched: sync_booking_slot_active keeps a slot active for
 * confirmed/checked_in/completed alike, so this transition never flips
 * `active`. The overlap check below is defence in depth — if another active
 * slot somehow shares the time (e.g. a backdated entry that skipped the
 * exclusion constraint), fail with a clear message instead of reopening into a
 * double-booking. Restaurants never auto-complete and are left exactly as is.
 */
async function reopenCompletedBookingAfterVoid(
  tx: Db,
  actor: AuditActor,
  bookingId: string,
  voidedInvoiceId: string,
): Promise<void> {
  const [booking] = await tx
    .select({ status: bookings.status, checkedInAt: bookings.checkedInAt })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, actor.tenantId)))
    .for('update')
    .limit(1)
  if (booking?.status !== 'completed') return

  const [tenant] = await tx
    .select({ industry: tenants.industry })
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1)
  if (tenant?.industry === 'restaurant') return

  const [stillLive] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.tenantId, actor.tenantId),
        eq(invoices.bookingId, bookingId),
        ne(invoices.status, 'void'),
        ne(invoices.id, voidedInvoiceId),
      ),
    )
    .limit(1)
  if (stillLive) return

  const clash = await tx.execute<{ id: string }>(sql`
    select o.id
      from booking_slots s
      join booking_slots o
        on o.resource_id = s.resource_id
       and o.active
       and o.id <> s.id
       and o.booking_id is distinct from s.booking_id
       and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
     where s.tenant_id = ${actor.tenantId}
       and s.booking_id = ${bookingId}
       and s.active and not s.backdated
       and not o.backdated
     limit 1
  `)
  if (clash.rows.length > 0) {
    throw new RefundError(
      'This booking cannot be reopened for re-billing: its time now overlaps another booking on the same resource.',
    )
  }

  const next = booking.checkedInAt ? 'checked_in' : 'confirmed'
  await tx
    .update(bookings)
    .set({ status: next, completedAt: null })
    .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, actor.tenantId)))

  await writeAudit(tx, actor, {
    action: 'booking.reopened_after_void',
    entityType: 'booking',
    entityId: bookingId,
    before: { status: 'completed' },
    after: { status: next, voided_invoice_id: voidedInvoiceId },
  })
}

/**
 * Clear bookings.deposit_review_required once the money it flagged has gone
 * back (audited). The flag means "the venue holds this customer's money and
 * owes a refund", so it only drops when NOTHING is still held for the booking:
 * no paid online deposit missing from every payments row (summarizeOnlineAdvance
 * .unapplied — a deposit on an invoice is accounted for and refunded through
 * that invoice) and no unconsumed advance tender. Otherwise a refund of one
 * invoice would hide a different, still-owed deposit.
 */
async function clearDepositReviewIfReturned(
  tx: Db,
  actor: AuditActor,
  bookingId: string,
  cause: { refundId?: string; voidedInvoiceId?: string },
): Promise<void> {
  if ((await summarizeOnlineAdvance(tx, actor.tenantId, bookingId)).unapplied > 0) return
  if (await hasUnconsumedAdvance(tx, actor.tenantId, bookingId)) return

  const [cleared] = await tx
    .update(bookings)
    .set({ depositReviewRequired: false })
    .where(
      and(
        eq(bookings.id, bookingId),
        eq(bookings.tenantId, actor.tenantId),
        eq(bookings.depositReviewRequired, true),
      ),
    )
    .returning({ id: bookings.id })
  if (!cleared) return
  await writeAudit(tx, actor, {
    action: 'booking.deposit_review_cleared',
    entityType: 'booking',
    entityId: cleared.id,
    before: { deposit_review_required: true },
    after: {
      deposit_review_required: false,
      ...(cause.refundId ? { refund_id: cause.refundId } : {}),
      ...(cause.voidedInvoiceId ? { voided_invoice_id: cause.voidedInvoiceId } : {}),
    },
  })
}

export type VoidInvoiceInput = { invoiceId: string; reason: string }

export type VoidedInvoice = {
  invoiceId: string
  invoiceNumber: string
  bookingId: string | null
  previousStatus: string
}

/**
 * Which billed orders go back to 'open' when `invoice` is voided.
 *
 * A booking has one live billing episode: a single invoice, or the checks of
 * one split bill. An order must reopen only when NO other live invoice still
 * covers it — otherwise it could be edited or billed a second time while a
 * paid check still stands for it.
 *
 *   - No other live invoice remains (a single bill, or the LAST live check of
 *     a split): every billed order of the booking reopens. This also covers an
 *     even split, whose checks carry no per-order lines at all.
 *   - Other live checks remain (split bill): an order reopens only if its lines
 *     sit on this check alone. It stays billed if another live check carries
 *     any of its lines (item / seat modes), or if any of its active lines is on
 *     no check of the group (pooled and spread across every check as shared
 *     adjustments — the even mode and seat mode's un-tagged items).
 */
async function ordersToReopenAfterVoid(
  tx: Db,
  tenantId: string,
  invoice: { id: string; bookingId: string | null; billGroupId: string | null },
  foodSourceIds: string[],
): Promise<string[]> {
  const fromThisInvoice = foodSourceIds.length
    ? (
        await tx
          .selectDistinct({ orderId: orderItems.orderId })
          .from(orderItems)
          .where(and(eq(orderItems.tenantId, tenantId), inArray(orderItems.id, foodSourceIds)))
      ).map((o) => o.orderId)
    : []

  if (!invoice.bookingId) return fromThisInvoice

  const others = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.tenantId, tenantId),
        eq(invoices.bookingId, invoice.bookingId),
        ne(invoices.status, 'void'),
        ne(invoices.id, invoice.id),
      ),
    )

  if (others.length === 0) {
    const billed = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.tenantId, tenantId), eq(orders.bookingId, invoice.bookingId), eq(orders.status, 'billed')))
    return [...new Set([...fromThisInvoice, ...billed.map((o) => o.id)])]
  }

  if (fromThisInvoice.length === 0) return []

  // Lines carried by the OTHER live checks, and by any check of the group at all.
  const coveredByOthers = new Set(
    (
      await tx
        .select({ sourceId: invoiceItems.sourceId })
        .from(invoiceItems)
        .where(and(eq(invoiceItems.tenantId, tenantId), inArray(invoiceItems.invoiceId, others.map((o) => o.id))))
    )
      .map((r) => r.sourceId)
      .filter((id): id is string => id !== null),
  )
  const onAnyCheck = new Set(foodSourceIds)
  for (const id of coveredByOthers) onAnyCheck.add(id)
  if (invoice.billGroupId) {
    const groupRows = await tx
      .select({ sourceId: invoiceItems.sourceId })
      .from(invoiceItems)
      .innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId))
      .where(and(eq(invoiceItems.tenantId, tenantId), eq(invoices.billGroupId, invoice.billGroupId)))
    for (const r of groupRows) if (r.sourceId) onAnyCheck.add(r.sourceId)
  }

  const lines = await tx
    .select({ id: orderItems.id, orderId: orderItems.orderId })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        inArray(orderItems.orderId, fromThisInvoice),
        eq(orderItems.voidStatus, 'active'),
      ),
    )
  const blocked = new Set<string>()
  for (const l of lines) {
    if (coveredByOthers.has(l.id) || !onAnyCheck.has(l.id)) blocked.add(l.orderId)
  }
  return fromThisInvoice.filter((id) => !blocked.has(id))
}

/**
 * Strike an invoice off.
 *
 * Never refunds anything. A bill whose captured payments are not fully refunded
 * is refused, because "VOID" next to ₹1,000 captured and ₹0 refunded is not a
 * state the books can be in. The manager refunds first, then voids.
 */
export async function voidInvoiceRecord(
  tx: Db,
  actor: AuditActor,
  input: VoidInvoiceInput,
): Promise<VoidedInvoice> {
  const [invoice] = await tx
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      status: invoices.status,
      total: invoices.total,
      bookingId: invoices.bookingId,
      promoCodeId: invoices.promoCodeId,
      billGroupId: invoices.billGroupId,
    })
    .from(invoices)
    .where(and(eq(invoices.id, input.invoiceId), eq(invoices.tenantId, actor.tenantId)))
    .for('update')
    .limit(1)

  if (!invoice) throw new RefundError('Invoice not found.')
  if (invoice.status === 'void') throw new RefundError('This invoice is already void.')

  const reason = input.reason.trim()
  if (!reason) throw new RefundError('A reason is required.')

  // THE rule. Judged on money, not on the invoice's own status, so a partially
  // refunded payment still blocks the void for whatever remains.
  const outstanding = await outstandingCapturedForInvoice(tx, actor.tenantId, invoice.id)
  if (paise(outstanding) > 0) {
    throw new RefundError(
      `Invoice cannot be voided until all captured payments are refunded. ${outstanding.toFixed(2)} is still held.`,
    )
  }

  await tx
    .update(invoices)
    .set({ status: 'void' })
    .where(and(eq(invoices.id, invoice.id), eq(invoices.tenantId, actor.tenantId)))

  // Loyalty goes back the way it came: points earned on a struck-off bill are
  // taken back, and points redeemed against it are returned. Without this a
  // customer could keep 100 points from a bill that never stood, or lose points
  // they spent on one. In this transaction, so it cannot come apart from the
  // void; idempotent per invoice via the ledger's unique index.
  // A void follows a full refund, so the proportional reconciliation above has
  // usually already reversed the earn; this converges on the remainder (and is a
  // no-op when it is already zero) and additionally RETURNS any points the
  // customer redeemed against a bill that no longer stands.
  await reconcileInvoiceAfterRefund(tx, actor.tenantId, invoice.id, invoice.id)
  const loyaltyReversal = await reverseLoyaltyForVoidedInvoice(tx, actor.tenantId, invoice.id)
  // Release any food orders this invoice claimed, so a re-bill of the booking
  // can pick them up again — otherwise they would sit at 'billed' forever,
  // invisible to loadFoodLines, and the food charge would be lost for good.
  // Safe to scope by "currently billed": only issueInvoiceForBooking ever sets
  // that status, and findLiveInvoice blocks a second live invoice for the same
  // booking, so no other invoice could have claimed these orders meanwhile.
  const foodSourceIds = (
    await tx
      .select({ sourceId: invoiceItems.sourceId })
      .from(invoiceItems)
      .where(
        and(
          eq(invoiceItems.tenantId, actor.tenantId),
          eq(invoiceItems.invoiceId, invoice.id),
          eq(invoiceItems.kind, 'food'),
        ),
      )
  )
    .map((i) => i.sourceId)
    .filter((id): id is string => id !== null)

  const orderIdsToReopen = await ordersToReopenAfterVoid(tx, actor.tenantId, invoice, foodSourceIds)
  if (orderIdsToReopen.length > 0) {
    await tx
      .update(orders)
      .set({ status: 'open' })
      .where(
        and(
          eq(orders.tenantId, actor.tenantId),
          inArray(orders.id, orderIdsToReopen),
          eq(orders.status, 'billed'),
        ),
      )
  }

  // M41 counter sales only: an order raised and paid in one step must be billable
  // AGAIN after a void, but collectTypedOrderPaymentCore / the counter re-bill treat
  // any order still pointing at an invoice as already paid. So detach it, give back
  // the promo use the voided bill consumed, and audit both. Scoped to
  // order_type = 'counter' on purpose: booking bills and takeaway/delivery orders
  // keep their existing void behaviour exactly. Stock is NOT touched here — the
  // food was made; the re-bill's reconcile finds need == done and writes nothing,
  // and an edit that cuts a line restores only the difference.
  const detached = await tx
    .update(orders)
    .set({ invoiceId: null })
    .where(and(eq(orders.tenantId, actor.tenantId), eq(orders.invoiceId, invoice.id), eq(orders.orderType, 'counter')))
    .returning({ id: orders.id })
  if (detached.length === 0 && invoice.promoCodeId) {
    // A booking (or split-check) invoice: the use it consumed goes back too, so
    // a re-bill can take the promo again and the counted uses stay correct.
    await releasePromoUse(tx, actor.tenantId, invoice.promoCodeId)
    await writeAudit(tx, actor, {
      action: 'invoice.promo_use_released',
      entityType: 'invoice',
      entityId: invoice.id,
      before: { promo_code_id: invoice.promoCodeId },
      after: { promo_use_released: true },
    })
  }
  if (detached.length > 0) {
    if (invoice.promoCodeId) await releasePromoUse(tx, actor.tenantId, invoice.promoCodeId)
    for (const o of detached) {
      await writeAudit(tx, actor, {
        action: 'counter_order.invoice_cleared',
        entityType: 'order',
        entityId: o.id,
        before: { invoice_id: invoice.id, invoice_number: invoice.invoiceNumber },
        after: { invoice_id: null, promo_use_released: Boolean(invoice.promoCodeId), reason },
      })
    }
  }

  if (invoice.bookingId) {
    await reopenCompletedBookingAfterVoid(tx, actor, invoice.bookingId, invoice.id)
    await clearDepositReviewIfReturned(tx, actor, invoice.bookingId, { voidedInvoiceId: invoice.id })
  }

  await writeAudit(tx, actor, {
    action: 'void_invoice',
    entityType: 'invoice',
    entityId: invoice.id,
    before: {
      status: invoice.status,
      invoice_number: invoice.invoiceNumber,
      total: invoice.total,
    },
    after: {
      status: 'void',
      invoice_number: invoice.invoiceNumber,
      total: invoice.total,
      reason,
      loyalty_earn_reversed: loyaltyReversal.earnReversed,
      loyalty_redeem_returned: loyaltyReversal.redeemReturned,
    },
  })

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    bookingId: invoice.bookingId,
    previousStatus: invoice.status,
  }
}
