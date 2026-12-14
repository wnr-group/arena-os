import type { MessageEvent } from './channels'

/**
 * The words of a booking message, and the arithmetic that keeps an SMS to one
 * segment. Pure — no I/O — so it is unit-testable.
 *
 * ── Why the SMS text lives here ─────────────────────────────────────────────
 * India's DLT rules make the gateway match an SMS against a REGISTERED template
 * character for character; only the {#var#} slots may vary. The text below is
 * therefore a mirror of what was registered, and must be changed together with
 * the template at the operator — never on its own.
 *
 * ── One segment ─────────────────────────────────────────────────────────────
 * A single SMS holds 160 characters in the GSM-7 alphabet, but a message with
 * even ONE character outside it (a Devanagari or Tamil business name, a curly
 * quote, an emoji) is sent as UCS-2, where the whole message — template text
 * included — holds only 70. The business name is the only free-form variable,
 * so it is the one that is cut, and the budget is decided by the encoding the
 * finished message will actually use.
 */

/** Characters one segment holds, by encoding. */
export const SMS_LIMIT_GSM7 = 160
export const SMS_LIMIT_UCS2 = 70

/** WhatsApp has no segment limit, but a long name makes an ugly message. */
export const WHATSAPP_NAME_MAX = 60

export type MessageVars = {
  businessName: string
  bookingRef: string
  /** Already formatted, e.g. "9 Dec, 6:00 PM". */
  when: string
}

const SMS_BODY: Record<MessageEvent, (v: MessageVars) => string> = {
  confirmed: (v) => `Booking ${v.bookingRef} confirmed at ${v.businessName} for ${v.when}. Thank you!`,
  cancelled: (v) => `Booking ${v.bookingRef} at ${v.businessName} has been cancelled.`,
}

// GSM 03.38 basic set, and the extension set whose members cost two characters.
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
const GSM_EXTENSION = '^{}\\[~]|€\f'
const BASIC_SET = new Set(GSM_BASIC)
const EXT_SET = new Set(GSM_EXTENSION)

/** Length of `text` as a carrier counts it, and which encoding carries it. */
export function smsLength(text: string): { encoding: 'gsm7' | 'ucs2'; length: number } {
  let length = 0
  for (const ch of text) {
    if (BASIC_SET.has(ch)) length += 1
    else if (EXT_SET.has(ch)) length += 2
    else return { encoding: 'ucs2', length: text.length } // UTF-16 code units
  }
  return { encoding: 'gsm7', length }
}

/** One line, no control characters, single spaces — safe in a template variable. */
export function cleanName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Cut to `max` code points (never splitting a surrogate pair), marking the cut. */
function cut(chars: string[], keep: number): string {
  return keep >= chars.length ? chars.join('') : `${chars.slice(0, Math.max(0, keep)).join('').trimEnd()}...`
}

export type SmsText = {
  text: string
  /** The business name as it appears in `text` — possibly shortened. */
  businessName: string
  encoding: 'gsm7' | 'ucs2'
  length: number
  truncated: boolean
}

/**
 * The SMS for `event`, with the business name shortened — only as far as needed
 * — so the whole message fits one segment in whatever encoding it ends up in.
 * If even an empty name cannot fit (the other variables are the culprit) the
 * shortest form is returned and `length` shows it is over; callers log that.
 */
export function buildSmsText(event: MessageEvent, vars: MessageVars): SmsText {
  const full = cleanName(vars.businessName) || 'us'
  const chars = Array.from(full)
  const render = (name: string) => SMS_BODY[event]({ ...vars, businessName: name })

  let last: SmsText | null = null
  for (let keep = chars.length; keep >= 0; keep--) {
    const name = cut(chars, keep)
    const text = render(name)
    const { encoding, length } = smsLength(text)
    const limit = encoding === 'gsm7' ? SMS_LIMIT_GSM7 : SMS_LIMIT_UCS2
    last = { text, businessName: name, encoding, length, truncated: keep < chars.length }
    if (length <= limit) return last
  }
  return last as SmsText
}

/** The business name for a WhatsApp template variable. */
export function whatsappName(businessName: string): string {
  const chars = Array.from(cleanName(businessName) || 'us')
  return cut(chars, WHATSAPP_NAME_MAX)
}

/**
 * "9 Dec, 6:00 PM" in the business's own timezone. Whitespace is normalised
 * because some ICU builds emit a narrow no-break space before AM/PM — a
 * non-GSM character that would silently push the SMS into UCS-2.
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
