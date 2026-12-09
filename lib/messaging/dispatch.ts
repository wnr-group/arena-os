import 'server-only'
import { after } from 'next/server'
import type { MessageEvent } from './channels'
import { sendBookingMessage } from './send'

/**
 * The one call every booking path makes once its transaction has COMMITTED:
 *
 *     dispatchBookingMessage(bookingId, 'confirmed')
 *
 * It returns immediately and sends after the response (`after()`), so the
 * network call to the gateway never slows the booking, and nothing it does can
 * fail the booking. Never call it inside a transaction — the message would go
 * out for a booking that might still roll back.
 *
 * "Exactly one message" does not rest on callers being careful: calling this
 * twice, from two paths, or on a retry or webhook redelivery, is harmless —
 * sendBookingMessage is keyed to (booking, event, channel) in the database.
 * Callers decide only WHETHER an event is a message at all (see the exclusions
 * in the M42 #5 ticket); they do not need to dedupe.
 */
export function dispatchBookingMessage(bookingId: string, event: MessageEvent): void {
  const run = async () => {
    try {
      await sendBookingMessage({ bookingId, event })
    } catch {
      /* sendBookingMessage never throws; this is belt and braces */
    }
  }
  try {
    after(run)
  } catch {
    // Outside a request scope (a script, a test): run unawaited.
    void run()
  }
}
