/** The channels a booking message can go out on, and what each one costs. */
export const MESSAGE_CHANNELS = ['whatsapp', 'sms'] as const
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number]

export const MESSAGE_EVENTS = ['confirmed', 'cancelled'] as const
export type MessageEvent = (typeof MESSAGE_EVENTS)[number]

export const MESSAGE_STATUSES = ['queued', 'sent', 'delivered', 'failed', 'skipped'] as const
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]

/** Credits one message costs. The single place the tariff lives. */
export const CHANNEL_CREDITS: Record<MessageChannel, number> = { whatsapp: 1, sms: 2 }

export const CHANNEL_LABELS: Record<MessageChannel, string> = { whatsapp: 'WhatsApp', sms: 'SMS' }
export const EVENT_LABELS: Record<MessageEvent, string> = { confirmed: 'Confirmed', cancelled: 'Cancelled' }

export const DEFAULT_LOW_BALANCE_THRESHOLD = 100
