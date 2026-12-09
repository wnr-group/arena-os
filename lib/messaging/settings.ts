import 'server-only'
import { desc, eq } from 'drizzle-orm'
import { withUser } from '@/db'
import { bookings, messageLog, messagingSettings } from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'
import { phoneForRole } from './mask'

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

const HISTORY_LIMIT = 100

export async function loadMessagingView(ctx: ActiveContext): Promise<{
  view: MessagingView
  history: MessageHistoryRow[]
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
      // Belt and braces: RLS already scopes this to the caller's tenant.
      .where(eq(messageLog.tenantId, ctx.tenant.id))
      .orderBy(desc(messageLog.createdAt))
      .limit(HISTORY_LIMIT)

    return {
      view: {
        ...settings,
        active: settings.platformEnabled && settings.ownerEnabled,
        state: balanceState(settings.balance, settings.lowBalanceThreshold),
      },
      history: rows.map((r) => ({ ...r, phone: phoneForRole(r.phone, ctx.role) })),
    }
  })
}
