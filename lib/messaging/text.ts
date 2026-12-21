import type { MessageEvent } from './channels'

/**
 * The words and variables of a booking message. Pure — no I/O — so it is
 * unit-testable.
 *
 * ── Why the SMS text is NOT sent by us ──────────────────────────────────────
 * India's DLT rules make the gateway match an SMS against a REGISTERED template
 * character for character; only the ##var## slots may vary. The text lives at
 * MSG91 (the flow's template); what we send is `template_id` and var1..var5.
 * SMS_TEMPLATE_TEXT below is a MIRROR of what was registered, kept so tests and
 * the test script can show and check the wording. Change it together with the
 * template at the operator — never on its own.
 */

/** WhatsApp has no segment limit, but a long name makes an ugly message. */
export const WHATSAPP_NAME_MAX = 60

/** The longest any single SMS template variable may be. */
export const SMS_VAR_MAX = 40

/** Used when a tenant's timezone is missing or not a real IANA zone. */
export const DEFAULT_SMS_TIMEZONE = 'Asia/Kolkata'

/** The DLT-approved text of each template. ##varN## are the MSG91 slots. */
export const SMS_TEMPLATE_TEXT: Record<MessageEvent, string> = {
  confirmed:
    'Dear ##var1##, thank you for booking with us. Your booking ##var2## at ##var3## for ##var4## on ##var5## is confirmed. Please show this booking ID at the venue for check-in. - ArenaOS',
  cancelled:
    'Dear ##var1##, your booking ##var2## at ##var3## for ##var4## on ##var5## has been cancelled. This slot is no longer reserved. Please contact the venue for any queries. - ArenaOS',
}

export type SmsVars = { var1: string; var2: string; var3: string; var4: string; var5: string }

/** The message a customer will read, with the variables filled in. */
export function renderSmsText(event: MessageEvent, v: SmsVars): string {
  return SMS_TEMPLATE_TEXT[event].replace(/##var([1-5])##/g, (_, n: string) => v[`var${n}` as keyof SmsVars])
}

/** One line, no control characters, single spaces — safe in a template variable. */
export function cleanName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Cut to `max` code points (never splitting a surrogate pair); no ellipsis. */
function cutChars(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : chars.slice(0, Math.max(0, max)).join('').trimEnd()
}

/** Cut to `max` code points (never splitting a surrogate pair), marking the cut. */
function cut(chars: string[], keep: number): string {
  return keep >= chars.length ? chars.join('') : `${chars.slice(0, Math.max(0, keep)).join('').trimEnd()}...`
}

/** The business name for a WhatsApp template variable. */
export function whatsappName(businessName: string): string {
  const chars = Array.from(cleanName(businessName) || 'us')
  return cut(chars, WHATSAPP_NAME_MAX)
}

/**
 * "9 Dec, 6:00 PM" in the business's own timezone. Whitespace is normalised
 * because some ICU builds emit a narrow no-break space before AM/PM.
 */
export function formatWhen(date: Date, timeZone: string): string {
  const text = new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
  return text.replace(/\s+/g, ' ').replace(/\b(am|pm)\b/i, (m) => m.toUpperCase())
}

// ── SMS variables ────────────────────────────────────────────────────────────

/**
 * MSG91 wants the number as digits with the country code, no '+'. Strips spaces,
 * '+', dashes and a leading 0, then: 10 digits → prefix 91; 12 digits starting
 * 91 → keep. Anything else is not a number we can send to: null.
 *
 * Not the same function as lib/customers/phone.ts's normalizePhone (that one
 * produces E.164 for storage); this one produces what the Flow API's `mobiles`
 * field takes.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length === 10) return `91${digits}`
  if (digits.length === 12 && digits.startsWith('91')) return digits
  return null
}

/** Last four digits only — the one form of a phone number that may be logged. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return `******${digits.slice(-4)}`
}

/** One template variable: clean, at most SMS_VAR_MAX characters, `fallback` when empty. */
export function smsVar(value: string | null | undefined, fallback = '-'): string {
  return cutChars(cleanName(value ?? ''), SMS_VAR_MAX) || fallback
}

/**
 * The customer's first name in normal capitalisation. A name typed in all
 * lower or all upper case ("santu", "SANTU") becomes "Santu"; one that already
 * mixes case ("McDonald", "DeShawn") is left as typed.
 */
function firstName(name: string | null | undefined): string {
  const word = cleanName(name ?? '').split(' ')[0] ?? ''
  if (!word) return ''
  const lower = word.toLocaleLowerCase('en-IN')
  const upper = word.toLocaleUpperCase('en-IN')
  if (word !== lower && word !== upper) return word
  const [first, ...rest] = Array.from(word)
  return first.toLocaleUpperCase('en-IN') + rest.join('').toLocaleLowerCase('en-IN')
}

/**
 * "<business>, <city>", or just "<business>" with no city. When it is too long
 * the BUSINESS NAME is shortened (no ellipsis) and the city is kept whole. Only
 * if the city alone cannot leave room for any of the name is the city cut.
 */
function venueVar(venueName: string, city: string | null | undefined): string {
  const name = cleanName(venueName)
  const c = cleanName(city ?? '')
  if (!c) return smsVar(name)
  if (!name) return smsVar(c)
  const room = SMS_VAR_MAX - 2 - Array.from(c).length // 2 for ", "
  if (room < 1) return smsVar(c)
  return `${cutChars(name, room)}, ${c}`
}

/** "first resource" plus " +N" for the others, within SMS_VAR_MAX. */
function resourceVar(resources: string[]): string {
  const names = [...new Set(resources.map((r) => cleanName(r)).filter(Boolean))]
  if (names.length === 0) return '-'
  const suffix = names.length > 1 ? ` +${names.length - 1}` : ''
  return `${cutChars(names[0], SMS_VAR_MAX - suffix.length)}${suffix}`
}

function validZone(timeZone: string | null | undefined): string {
  if (!timeZone) return DEFAULT_SMS_TIMEZONE
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return timeZone
  } catch {
    return DEFAULT_SMS_TIMEZONE
  }
}

function clockParts(d: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(d)
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? ''
  const day = get('day')
  const month = get('month')
  const year = get('year')
  return {
    date: `${day} ${month} ${year}`,
    clock: `${get('hour')}:${get('minute')}`,
    period: get('dayPeriod').replace(/\s+/g, '').toUpperCase(),
  }
}

/**
 * "18 Dec 2026, 6:30 to 7:30 PM" — in `timeZone`, 12-hour clock. The AM/PM is
 * written once when start and end share it ("6:30 to 7:30 PM") and twice when
 * they differ ("11:30 AM to 12:30 PM"). No usable end (an open-tab walk-in):
 * "18 Dec 2026, 6:30 PM".
 */
export function formatSmsDateTime(start: Date, end: Date | null, timeZone: string): string {
  const zone = validZone(timeZone)
  const s = clockParts(start, zone)
  if (!end || end.getTime() <= start.getTime()) return `${s.date}, ${s.clock} ${s.period}`
  const e = clockParts(end, zone)
  const sameDay = s.date === e.date
  const from = sameDay && s.period === e.period ? s.clock : `${s.clock} ${s.period}`
  return `${s.date}, ${from} to ${e.clock} ${e.period}`
}

export type SmsVarsInput = {
  customerName: string | null
  bookingRef: string
  venueName: string
  city: string | null
  /** Distinct resource names in booking order. */
  resources: string[]
  startsAt: Date
  endsAt: Date | null
  timeZone: string
}

/** var1..var5 for both templates — same order, each clean and at most 40 characters. */
export function buildVars(i: SmsVarsInput): SmsVars {
  return {
    var1: smsVar(firstName(i.customerName), 'Customer'),
    var2: smsVar(i.bookingRef),
    var3: smsVar(venueVar(i.venueName, i.city)),
    var4: smsVar(resourceVar(i.resources)),
    var5: smsVar(formatSmsDateTime(i.startsAt, i.endsAt, i.timeZone)),
  }
}
