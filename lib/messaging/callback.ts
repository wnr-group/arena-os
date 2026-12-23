import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * Reading and authenticating MSG91 delivery-status callbacks. Pure, so it is
 * testable without a request.
 */

/**
 * One actionable update. At least one of the two ids is present: MSG91's own
 * request id, and/or our `crqid` (the message_log id we sent, validated as a UUID).
 */
export type ParsedStatus = {
  providerMessageId?: string
  crqid?: string
  status: 'delivered' | 'failed'
  reason?: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A value is only ever used to find a message row if it is a well-formed UUID (lower-cased). */
export function validCrqid(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : ''
  return UUID_RE.test(s) ? s.toLowerCase() : null
}

/** Compare secrets without leaking their length or content through timing. */
export function secretMatches(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected) return false // unset secret = fail closed
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

const DELIVERED = new Set(['delivered', 'read', 'success'])
const FAILED = new Set(['failed', 'failure', 'undelivered', 'rejected', 'expired', 'error', 'blocked'])

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null
}

/**
 * Pull the actionable updates out of a callback body. MSG91 sends one object or
 * an array, with the id under a few spellings depending on the product. 'sent'
 * and other interim states are not actionable (we already record `sent`), so
 * they are dropped, as is anything we cannot read.
 */
export function parseDeliveryCallback(body: unknown): ParsedStatus[] {
  const items = Array.isArray(body) ? body : [body]
  const out: ParsedStatus[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    // MSG91's WhatsApp report carries our CRQID as `crqid` (documented sample) —
    // `CRQID` is accepted too. It is only trusted when it is a UUID.
    // `uuid` there is Meta's wamid, not MSG91's request id, so `requestId` wins.
    const id = str(o.requestId) ?? str(o.request_id) ?? str(o.uuid) ?? str(o.messageId) ?? str(o.message_id)
    const crqid = validCrqid(o.crqid) ?? validCrqid(o.CRQID)
    // The WhatsApp report names the state `eventName`; other products use `status`.
    const raw = (str(o.status) ?? str(o.eventName) ?? str(o.deliveryStatus) ?? str(o.delivery_status) ?? '').toLowerCase()
    if (!id && !crqid) continue
    const ids = { ...(id ? { providerMessageId: id } : {}), ...(crqid ? { crqid } : {}) }
    if (DELIVERED.has(raw)) out.push({ ...ids, status: 'delivered' })
    else if (FAILED.has(raw)) {
      const reason = str(o.reason) ?? str(o.errorCode) ?? str(o.error_code) ?? str(o.description) ?? undefined
      out.push({ ...ids, status: 'failed', reason: reason?.slice(0, 60) })
    }
  }
  return out
}
