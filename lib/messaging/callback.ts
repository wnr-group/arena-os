import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * Reading and authenticating MSG91 delivery-status callbacks. Pure, so it is
 * testable without a request.
 */

export type ParsedStatus = { providerMessageId: string; status: 'delivered' | 'failed'; reason?: string }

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
    const id = str(o.requestId) ?? str(o.request_id) ?? str(o.uuid) ?? str(o.messageId) ?? str(o.message_id)
    const raw = (str(o.status) ?? str(o.deliveryStatus) ?? str(o.delivery_status) ?? '').toLowerCase()
    if (!id) continue
    if (DELIVERED.has(raw)) out.push({ providerMessageId: id, status: 'delivered' })
    else if (FAILED.has(raw)) {
      const reason = str(o.reason) ?? str(o.errorCode) ?? str(o.error_code) ?? str(o.description) ?? undefined
      out.push({ providerMessageId: id, status: 'failed', reason: reason?.slice(0, 60) })
    }
  }
  return out
}
