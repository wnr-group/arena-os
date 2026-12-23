import type { MessageChannel, MessageEvent } from './channels'

/**
 * The seam between the sender and a gateway. The sender (send.ts) only ever
 * talks to this interface, so tests substitute a fake and no suite makes a real
 * HTTP call; msg91.ts is the one real implementation.
 */

export type OutboundMessage = {
  /** E.164, e.g. '+919876543210'. */
  phone: string
  event: MessageEvent
  businessName: string
  bookingRef: string
  /** Formatted in the business's timezone, e.g. "9 Dec, 6:00 PM". WhatsApp only. */
  when: string
  // ── what the SMS template variables are built from (WhatsApp ignores these) ──
  bookingId: string
  customerName: string | null
  /** The branch's city, when the owner has set one. */
  city: string | null
  /** Distinct resource names, in the order the booking uses them. */
  resources: string[]
  startsAt: Date
  /** Null for an open-tab walk-in, which has no end yet. */
  endsAt: Date | null
  /** The tenant's IANA timezone. */
  timeZone: string
  /**
   * Our own message_log id, sent to the gateway as crqid so a delivery callback
   * can be matched to the row even if recording the gateway's id failed.
   * Optional: a gateway that does not echo it simply ignores it.
   */
  clientRef?: string
}

export type SendFailureCode = 'not_configured' | 'rejected' | 'unreachable' | 'bad_phone'

/**
 * A send that did not go out. `message` is sanitised and safe to log — it never
 * holds the auth key, the phone number or the message text.
 */
export class MessagingSendError extends Error {
  readonly code: SendFailureCode
  constructor(code: SendFailureCode, message: string) {
    super(message)
    this.name = 'MessagingSendError'
    this.code = code
  }
}

export type MessagingProvider = {
  /** False when the credentials / template ids for `channel` are not all set. */
  isConfigured(channel: MessageChannel): boolean
  /** Resolves with the gateway's id for the message, throws MessagingSendError. */
  sendWhatsApp(m: OutboundMessage): Promise<{ providerMessageId: string }>
  sendSms(m: OutboundMessage): Promise<{ providerMessageId: string }>
}
