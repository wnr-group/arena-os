import 'server-only'
import { sql } from 'drizzle-orm'
import type { DB } from '@/db'
import { messageLog } from '@/db/schema'
import type { MessageChannel, MessageEvent } from './channels'

/**
 * Find-or-create the log row for one booking + event + channel. The unique
 * index makes this race-safe: two concurrent or repeated calls get the SAME
 * row, so a retry can never create a second message — and the ledger's
 * one-reserve-per-message rule means that row is never charged twice.
 *
 * Owner connection only: arena_app can read the log, never write it.
 */
export async function getOrCreateMessage(
  db: DB,
  input: {
    tenantId: string
    bookingId: string
    event: MessageEvent
    channel: MessageChannel
    recipientPhone?: string | null
  },
): Promise<{ id: string; status: string; created: boolean }> {
  const inserted = await db
    .insert(messageLog)
    .values({
      tenantId: input.tenantId,
      bookingId: input.bookingId,
      event: input.event,
      channel: input.channel,
      recipientPhone: input.recipientPhone ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: messageLog.id, status: messageLog.status })
  if (inserted[0]) return { ...inserted[0], created: true }

  const res = await db.execute<{ id: string; status: string }>(sql`
    select id, status from public.message_log
     where booking_id = ${input.bookingId}::uuid and event = ${input.event} and channel = ${input.channel}`)
  return { ...res.rows[0], created: false }
}
