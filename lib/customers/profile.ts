import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { withUser } from '@/db'
import {
  customers,
  customerNotes,
  memberships,
  bookings,
  bookingSlots,
  walletTransactions,
  loyaltyTransactions,
} from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'
import { hasEntitlement, requireEntitlement } from '@/lib/platform/entitlement-guard'
import { CUSTOMER_FEATURES } from './features'
import { walletBalance, loyaltyPoints } from './ledger'
import {
  expireLapsed,
  listCustomerMemberships,
  type CustomerMembership,
} from '@/lib/memberships/customer-memberships'

/**
 * Everything the customer profile renders, loaded in ONE RLS-scoped transaction.
 */

/** How much history the profile shows before it needs its own paged view. */
export const HISTORY_LIMIT = 20
export const LEDGER_LIMIT = 10

export type ProfileBooking = {
  id: string
  bookingNumber: string
  status: string
  source: string
  total: string
  createdAt: Date
  startsAt: Date | null
  endsAt: Date | null
  resources: string[]
  minutes: number
}

export type ProfileNote = {
  id: string
  body: string
  createdAt: Date
  /** Equal to createdAt until the note is edited (migration 0009). */
  updatedAt: Date
  createdByName: string | null
}

export type WalletEntry = {
  id: string
  amount: string
  reason: string | null
  sourceType: string | null
  createdAt: Date
}

export type LoyaltyEntry = {
  id: string
  points: number
  reason: string | null
  sourceType: string | null
  createdAt: Date
}

export type CustomerProfileData = {
  customer: typeof customers.$inferSelect
  /**
   * Which optional parts of the profile this plan includes. Sections the plan
   * does not include are EMPTY here (never loaded), and the page hides them from
   * this, not from a separate check, so the two cannot disagree.
   */
  access: { crm: boolean; loyalty: boolean }
  stats: {
    totalBookings: number
    totalVisits: number
    walletBalance: number
    loyaltyPoints: number
  }
  bookings: ProfileBooking[]
  notes: ProfileNote[]
  wallet: WalletEntry[]
  loyalty: LoyaltyEntry[]
  /** Every membership the customer has held, newest first (AROS-60). */
  memberships: CustomerMembership[]
}

/**
 * Load a customer profile, or null when the id does not exist IN THIS TENANT —
 * which RLS makes indistinguishable from "does not exist at all".
 */
export async function getCustomerProfile(
  ctx: ActiveContext,
  customerId: string,
): Promise<CustomerProfileData | null> {
  const tenantId = ctx.tenant.id

  // Basic list is the floor: a profile is reached through the directory. CRM and
  // Loyalty are separate switches, neither implying the other.
  await requireEntitlement(ctx, CUSTOMER_FEATURES.basicList)
  const [crm, loyaltyOn] = await Promise.all([
    hasEntitlement(ctx, CUSTOMER_FEATURES.crm),
    hasEntitlement(ctx, CUSTOMER_FEATURES.loyalty),
  ])

  return withUser(ctx.user.id, async (tx) => {
    const [customer] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.id, customerId)))
      .limit(1)

    if (!customer) return null

    // ── CRM: history, notes and the wallet ledger ─────────────────────────────
    let counts: { totalBookings: number; totalVisits: number } | undefined
    let history: ProfileBooking[] = []
    let notes: ProfileNote[] = []
    let wallet: WalletEntry[] = []
    let balance = 0
    if (crm) {
    const forCustomer = and(eq(bookings.tenantId, tenantId), eq(bookings.customerId, customerId))

    // Both counts in one pass. A "visit" is a booking the customer actually
    // turned up for — checked in or completed — so cancellations and no-shows
    // count as bookings but not as visits.
    ;[counts] = await tx
      .select({
        totalBookings: sql<number>`count(*)::int`,
        totalVisits: sql<number>`count(*) filter (
          where ${bookings.status} in ('checked_in','completed')
        )::int`,
      })
      .from(bookings)
      .where(forCustomer)

    const bookingRows = await tx
      .select({
        id: bookings.id,
        bookingNumber: bookings.bookingNumber,
        status: bookings.status,
        source: bookings.source,
        total: bookings.total,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .where(forCustomer)
      .orderBy(desc(bookings.createdAt))
      .limit(HISTORY_LIMIT)

    // Slots for every listed booking in a single round trip.
    const slotRows = bookingRows.length
      ? await tx
          .select({
            bookingId: bookingSlots.bookingId,
            resourceName: bookingSlots.resourceName,
            startsAt: bookingSlots.startsAt,
            endsAt: bookingSlots.endsAt,
          })
          .from(bookingSlots)
          .where(
            and(
              eq(bookingSlots.tenantId, tenantId),
              inArray(
                bookingSlots.bookingId,
                bookingRows.map((b) => b.id),
              ),
            ),
          )
      : []

    const slotsByBooking = new Map<string, typeof slotRows>()
    for (const s of slotRows) {
      // Nullable since 0116 — an event resource block has no booking. The inArray
      // above cannot match one; this narrows the type without asserting it.
      if (!s.bookingId) continue
      const list = slotsByBooking.get(s.bookingId)
      if (list) list.push(s)
      else slotsByBooking.set(s.bookingId, [s])
    }

    history = bookingRows.map((b) => {
      const slots = slotsByBooking.get(b.id) ?? []
      // M21: an open-tab walk-in slot has no ends_at until checkout — its
      // duration isn't knowable yet, so it's excluded from both the minutes
      // total and the ends-at range rather than treated as zero-length.
      const minutes = slots.reduce(
        (sum, s) => sum + (s.endsAt ? (s.endsAt.getTime() - s.startsAt.getTime()) / 60_000 : 0),
        0,
      )
      const starts = slots.map((s) => s.startsAt.getTime())
      const ends = slots.flatMap((s) => (s.endsAt ? [s.endsAt.getTime()] : []))
      return {
        ...b,
        resources: [...new Set(slots.map((s) => s.resourceName))],
        minutes: Math.round(minutes),
        startsAt: starts.length ? new Date(Math.min(...starts)) : null,
        endsAt: ends.length ? new Date(Math.max(...ends)) : null,
      }
    })

    // Notes carry the membership that wrote them; left-join so a note survives
    // its author leaving the team (created_by is ON DELETE SET NULL).
    notes = await tx
      .select({
        id: customerNotes.id,
        body: customerNotes.body,
        createdAt: customerNotes.createdAt,
        updatedAt: customerNotes.updatedAt,
        createdByName: memberships.fullName,
      })
      .from(customerNotes)
      .leftJoin(memberships, eq(memberships.id, customerNotes.createdBy))
      .where(and(eq(customerNotes.tenantId, tenantId), eq(customerNotes.customerId, customerId)))
      .orderBy(desc(customerNotes.createdAt))

    wallet = await tx
      .select({
        id: walletTransactions.id,
        amount: walletTransactions.amount,
        reason: walletTransactions.reason,
        sourceType: walletTransactions.sourceType,
        createdAt: walletTransactions.createdAt,
      })
      .from(walletTransactions)
      .where(
        and(
          eq(walletTransactions.tenantId, tenantId),
          eq(walletTransactions.customerId, customerId),
        ),
      )
      .orderBy(desc(walletTransactions.createdAt))
      .limit(LEDGER_LIMIT)
    balance = await walletBalance(tx, tenantId, customerId)
    }

    // ── Loyalty: the points ledger ────────────────────────────────────────────
    let loyalty: LoyaltyEntry[] = []
    let points = 0
    if (loyaltyOn) {
    loyalty = await tx
      .select({
        id: loyaltyTransactions.id,
        points: loyaltyTransactions.points,
        reason: loyaltyTransactions.reason,
        sourceType: loyaltyTransactions.sourceType,
        createdAt: loyaltyTransactions.createdAt,
      })
      .from(loyaltyTransactions)
      .where(
        and(
          eq(loyaltyTransactions.tenantId, tenantId),
          eq(loyaltyTransactions.customerId, customerId),
        ),
      )
      .orderBy(desc(loyaltyTransactions.createdAt))
      .limit(LEDGER_LIMIT)
    points = await loyaltyPoints(tx, tenantId, customerId)
    }

    // Balances are summed over the WHOLE ledger by the canonical helpers in
    // ./ledger.ts — never over the truncated lists above, and never read from a
    // stored column, because no such column exists (migration 0006).
    // Tidy any lapsed membership before listing, so the profile does not show a
    // stale "active" badge. Cosmetic only: isEligible() tests the clock as well
    // as the column, so nothing about benefits depends on this having run.
    await expireLapsed(tx, tenantId, customerId)
    const membershipRows = await listCustomerMemberships(tx, tenantId, customerId)

    // Balances are read inside their own sections above, sequentially: they share
    // ONE transaction client, and a Postgres connection cannot run two queries at
    // once (pg deprecates it and removes it in v9).
    return {
      customer,
      access: { crm, loyalty: loyaltyOn },
      stats: {
        totalBookings: counts?.totalBookings ?? 0,
        totalVisits: counts?.totalVisits ?? 0,
        walletBalance: balance,
        loyaltyPoints: points,
      },
      bookings: history,
      notes,
      wallet,
      loyalty,
      memberships: membershipRows,
    }
  })
}
