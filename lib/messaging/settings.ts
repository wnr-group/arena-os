import 'server-only'
import { and, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm'
import { withUser } from '@/db'
import { bookings, messageLog, messagingSettings } from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'
import { phoneForRole } from './mask'
import { MESSAGE_CHANNELS, MESSAGE_EVENTS, MESSAGE_STATUSES } from './channels'

/**
 * The business's own view of messaging: its switches, balance and message
 * history. Read through withUser() on the restricted connection, so RLS is the
 * tenant boundary AND the role boundary (owner / manager only) — a cashier gets
 * no rows even if a page forgot to check.
 */

export type MessagingView = {
  platformEnabled: boolean
  ownerEnabled: boolean
  lowBalanceThreshold: number
  balance: number
  /** Sending is live: both switches on. */
  active: boolean
  state: 'ok' | 'low' | 'empty'
}

export type MessageHistoryRow = {
  id: string
  createdAt: Date
  bookingNumber: string | null
  event: string
  channel: string
  status: string
  skipReason: string | null
  creditsCharged: number
  /** Already masked for the viewer's role. */
  phone: string
}

export function balanceState(balance: number, threshold: number): MessagingView['state'] {
  if (balance <= 0) return 'empty'
  return balance < threshold ? 'low' : 'ok'
}

export const HISTORY_PAGE_SIZE = 10

export type HistoryFilters = {
  q: string
  channel: string
  status: string
  event: string
  page: number
  pageSize: number
}

export type HistoryStats = { total: number; sent: number; skipped: number; failed: number; credits: number }

/** Keep only values the filters know about, so a hand-edited URL can't reach the query. */
export function parseHistoryFilters(sp: Record<string, string | undefined>, pageSize: number): HistoryFilters {
  const pick = (v: string | undefined, allowed: readonly string[]) => (v && allowed.includes(v) ? v : '')
  const page = Number(sp.page)
  return {
    q: (sp.q ?? '').trim().slice(0, 40),
    channel: pick(sp.channel, MESSAGE_CHANNELS),
    status: pick(sp.status, MESSAGE_STATUSES),
    event: pick(sp.event, MESSAGE_EVENTS),
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize,
  }
}

export async function loadMessagingView(
  ctx: ActiveContext,
  filters: HistoryFilters,
): Promise<{
  view: MessagingView
  history: MessageHistoryRow[]
  total: number
  page: number
  stats: HistoryStats
}> {
  return withUser(ctx.user.id, async (tx) => {
    const [s] = await tx
      .select({
        platformEnabled: messagingSettings.platformEnabled,
        ownerEnabled: messagingSettings.ownerEnabled,
        lowBalanceThreshold: messagingSettings.lowBalanceThreshold,
        balance: messagingSettings.creditBalance,
      })
      .from(messagingSettings)
      .where(eq(messagingSettings.tenantId, ctx.tenant.id))
      .limit(1)

    const settings = s ?? { platformEnabled: false, ownerEnabled: false, lowBalanceThreshold: 100, balance: 0 }

    // Belt and braces: RLS already scopes this to the caller's tenant.
    const tenantOnly = eq(messageLog.tenantId, ctx.tenant.id)

    // Overall figures ignore the filters, so the summary row doesn't move as you narrow the list.
    const [agg] = await tx
      .select({
        total: count(),
        sent: sql<number>`count(*) filter (where ${messageLog.status} in ('sent', 'delivered'))::int`,
        skipped: sql<number>`count(*) filter (where ${messageLog.status} = 'skipped')::int`,
        failed: sql<number>`count(*) filter (where ${messageLog.status} = 'failed')::int`,
        credits: sql<number>`coalesce(sum(${messageLog.creditsCharged}), 0)::int`,
      })
      .from(messageLog)
      .where(tenantOnly)

    const conds: (SQL | undefined)[] = [tenantOnly]
    if (filters.channel) conds.push(eq(messageLog.channel, filters.channel))
    if (filters.status) conds.push(eq(messageLog.status, filters.status))
    if (filters.event) conds.push(eq(messageLog.event, filters.event))
    if (filters.q) {
      // Phone numbers are masked for managers, so only the owner may search by one.
      const like = `%${filters.q.replace(/[\\%_]/g, '\\$&')}%`
      conds.push(
        ctx.role === 'owner'
          ? or(ilike(bookings.bookingNumber, like), ilike(messageLog.recipientPhone, like))
          : ilike(bookings.bookingNumber, like),
      )
    }
    const where = and(...conds)

    const [{ n: total }] = await tx
      .select({ n: count() })
      .from(messageLog)
      .leftJoin(bookings, eq(bookings.id, messageLog.bookingId))
      .where(where)

    const lastPage = Math.max(1, Math.ceil(total / filters.pageSize))
    const page = Math.min(filters.page, lastPage)

    const rows = await tx
      .select({
        id: messageLog.id,
        createdAt: messageLog.createdAt,
        bookingNumber: bookings.bookingNumber,
        event: messageLog.event,
        channel: messageLog.channel,
        status: messageLog.status,
        skipReason: messageLog.skipReason,
        creditsCharged: messageLog.creditsCharged,
        phone: messageLog.recipientPhone,
      })
      .from(messageLog)
      .leftJoin(bookings, eq(bookings.id, messageLog.bookingId))
      .where(where)
      .orderBy(desc(messageLog.createdAt), desc(messageLog.id))
      .limit(filters.pageSize)
      .offset((page - 1) * filters.pageSize)

    return {
      view: {
        ...settings,
        active: settings.platformEnabled && settings.ownerEnabled,
        state: balanceState(settings.balance, settings.lowBalanceThreshold),
      },
      history: rows.map((r) => ({ ...r, phone: phoneForRole(r.phone, ctx.role) })),
      total,
      page,
      stats: agg,
    }
  })
}
