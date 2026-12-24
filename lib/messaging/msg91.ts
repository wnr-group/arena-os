import 'server-only'
import type { MessageChannel, MessageEvent } from './channels'
import { MessagingSendError, type MessagingProvider, type OutboundMessage } from './provider'
import { buildVars, maskPhone, normalizePhone, whatsappName } from './text'

/**
 * MSG91 delivery of booking messages: WhatsApp template messages and DLT SMS.
 *
 * Same ground rules as lib/otp/msg91.ts — plain `fetch` and the auth key only
 * ever in a request header. The auth key is never logged. The SMS path logs one
 * line per send (booking id, HTTP status, MSG91's response, phone masked to its
 * last 4 digits); the WhatsApp path logs nothing. Everything comes from the
 * environment and FAILS CLOSED: a channel with any missing setting reports
 * `isConfigured() === false` and the sender skips it rather than sending
 * something half-formed.
 *
 *   MSG91_AUTH_KEY                      shared with the OTP flow
 *   MSG91_WA_NUMBER                     the integrated WhatsApp business number
 *   MSG91_WA_NAMESPACE                  the WhatsApp template namespace
 *   MSG91_WA_TEMPLATE_CONFIRMED / _CANCELLED
 *   MSG91_SMS_TEMPLATE_CONFIRMED / _CANCELLED   MSG91 flow template ids (DLT)
 *
 * SMS needs only the key and the two template ids: the sender header and the
 * DLT entity are linked to the flow inside MSG91, so they are not sent.
 *
 * ── Verify before go-live ───────────────────────────────────────────────────
 * Request/response shapes follow MSG91's v5 docs for the bulk WhatsApp endpoint
 * and the Flow SMS API. WhatsApp body variables are body_1..3 (business name,
 * booking number, date/time). SMS flow variables are var1..var5 (first name,
 * booking number, "business, city", resource, date and time) — see text.ts's
 * SMS_TEMPLATE_TEXT; they must match the approved templates.
 */

const WA_URL = 'https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/'
const SMS_URL = 'https://control.msg91.com/api/v5/flow/'
const TIMEOUT_MS = 6_000

type Env = NodeJS.ProcessEnv

const get = (env: Env, k: string) => env[k]?.trim() || null

type WaConfig = { authKey: string; number: string; namespace: string; templates: Record<MessageEvent, string> }
type SmsConfig = { authKey: string; templates: Record<MessageEvent, string> }

function waConfig(env: Env): WaConfig | null {
  const authKey = get(env, 'MSG91_AUTH_KEY')
  const number = get(env, 'MSG91_WA_NUMBER')
  const namespace = get(env, 'MSG91_WA_NAMESPACE')
  const confirmed = get(env, 'MSG91_WA_TEMPLATE_CONFIRMED')
  const cancelled = get(env, 'MSG91_WA_TEMPLATE_CANCELLED')
  if (!authKey || !number || !namespace || !confirmed || !cancelled) return null
  return { authKey, number, namespace, templates: { confirmed, cancelled } }
}

function smsConfig(env: Env): SmsConfig | null {
  const authKey = get(env, 'MSG91_AUTH_KEY')
  const confirmed = get(env, 'MSG91_SMS_TEMPLATE_CONFIRMED')
  const cancelled = get(env, 'MSG91_SMS_TEMPLATE_CANCELLED')
  if (!authKey || !confirmed || !cancelled) return null
  return { authKey, templates: { confirmed, cancelled } }
}

/** MSG91 wants digits only, country code first. */
function mobile(e164: string): string {
  if (!/^\+[1-9][0-9]{7,14}$/.test(e164)) throw new MessagingSendError('bad_phone', 'Recipient is not an E.164 number.')
  return e164.slice(1)
}

/** One POST to MSG91: the HTTP status and the (possibly empty) JSON body. */
async function request(url: string, authKey: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { authkey: authKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch {
    throw new MessagingSendError('unreachable', 'Could not reach MSG91.')
  }
  let json: Record<string, unknown> = {}
  try {
    json = (await res.json()) as Record<string, unknown>
  } catch {
    /* non-JSON body — the status will have to do */
  }
  return { status: res.status, json }
}

/** The WhatsApp call: any 2xx that is not an error payload is accepted. */
async function post(url: string, authKey: string, body: unknown): Promise<Record<string, unknown>> {
  const { status, json } = await request(url, authKey, body)
  if (status >= 500 || status === 429) {
    throw new MessagingSendError('unreachable', `MSG91 answered ${status}.`)
  }
  if (status < 200 || status >= 300) {
    // Do not echo the gateway's text: auth errors can quote part of the key.
    throw new MessagingSendError('rejected', `MSG91 rejected the request (${status}).`)
  }
  // MSG91 answers 200 with an error payload for several real failures.
  const failed = json.type === 'error' || json.status === 'fail' || json.status === 'error'
  if (failed) throw new MessagingSendError('rejected', 'MSG91 did not accept the message.')
  return json
}

/** MSG91's answer as a log-safe string: the key (or the start of it) removed, and capped. */
function logSafe(json: Record<string, unknown>, authKey: string): string {
  let text = JSON.stringify(json)
  text = text.split(authKey).join('[redacted]')
  // Auth errors can quote part of the key; take out its start too.
  if (authKey.length >= 12) text = text.split(authKey.slice(0, 8)).join('[redacted]')
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

/**
 * The SMS call. Success is HTTP 200 AND a body of type "success" — anything
 * else is a failure. Every outcome is logged with the booking id, the status,
 * MSG91's response and the phone masked to its last 4 digits.
 */
async function postSms(
  authKey: string,
  body: unknown,
  who: { bookingId: string; phone: string },
): Promise<Record<string, unknown>> {
  const tag = `[msg91-sms] booking=${who.bookingId} phone=${maskPhone(who.phone)}`
  let reply: Awaited<ReturnType<typeof request>>
  try {
    reply = await request(SMS_URL, authKey, body)
  } catch (e) {
    console.error(`${tag} status=none response=no answer from MSG91`)
    throw e
  }
  const { status, json } = reply
  const accepted = status === 200 && json.type === 'success'
  const line = `${tag} status=${status} response=${logSafe(json, authKey)}`
  if (accepted) console.info(line)
  else console.error(line)

  if (status >= 500 || status === 429) throw new MessagingSendError('unreachable', `MSG91 answered ${status}.`)
  if (!accepted) throw new MessagingSendError('rejected', 'MSG91 did not accept the message.')
  return json
}

/**
 * MSG91's CRQID: a caller-chosen id (top level of the request) that MSG91's docs
 * say comes back as `crqid` in the WhatsApp delivery webhook. Its docs spell the
 * request key `CRQID` on one page and `crqid` on another, so both are sent.
 * Alphanumerics plus _ . - only, 80 max. Sent on WhatsApp only (the SMS Flow body
 * is exactly template_id, short_url and recipients). The echo is documented but
 * not yet seen in a live callback (see docs/messaging-rollout.md), so a callback
 * is matched by it only as a second way to find the row, never as the only one.
 */
function crqid(m: OutboundMessage): { crqid?: string; CRQID?: string } {
  return m.clientRef && /^[A-Za-z0-9_.-]{1,80}$/.test(m.clientRef) ? { crqid: m.clientRef, CRQID: m.clientRef } : {}
}

function idOf(json: Record<string, unknown>): string {
  // WhatsApp returns { request_id }, the SMS flow returns { message: '<request id>' }.
  const id = json.request_id ?? json.requestId ?? json.message
  if (typeof id !== 'string' || !id) throw new MessagingSendError('rejected', 'MSG91 returned no message id.')
  return id
}

export function createMsg91Provider(env: Env = process.env): MessagingProvider {
  return {
    isConfigured(channel: MessageChannel) {
      return (channel === 'whatsapp' ? waConfig(env) : smsConfig(env)) !== null
    },

    async sendWhatsApp(m: OutboundMessage) {
      const c = waConfig(env)
      if (!c) throw new MessagingSendError('not_configured', 'WhatsApp is not configured.')
      const json = await post(WA_URL, c.authKey, {
        ...crqid(m),
        integrated_number: c.number,
        content_type: 'template',
        payload: {
          messaging_product: 'whatsapp',
          type: 'template',
          template: {
            name: c.templates[m.event],
            language: { code: 'en', policy: 'deterministic' },
            namespace: c.namespace,
            to_and_components: [
              {
                to: [mobile(m.phone)],
                components: {
                  body_1: { type: 'text', value: whatsappName(m.businessName) },
                  body_2: { type: 'text', value: m.bookingRef },
                  body_3: { type: 'text', value: m.when },
                },
              },
            ],
          },
        },
      })
      return { providerMessageId: idOf(json) }
    },

    async sendSms(m: OutboundMessage) {
      const c = smsConfig(env)
      if (!c) throw new MessagingSendError('not_configured', 'SMS is not configured.')
      // The template text is fixed at the operator (SMS_TEMPLATE_TEXT mirrors it);
      // we send its id and the five variables.
      const mobiles = normalizePhone(m.phone)
      if (!mobiles) {
        console.warn(`[msg91-sms] booking=${m.bookingId} phone=${maskPhone(m.phone)} is not a sendable number; SMS not sent`)
        throw new MessagingSendError('bad_phone', 'Recipient is not a 10-digit Indian number.')
      }
      const vars = buildVars({
        customerName: m.customerName,
        bookingRef: m.bookingRef,
        venueName: m.businessName,
        city: m.city,
        resources: m.resources,
        startsAt: m.startsAt,
        endsAt: m.endsAt,
        timeZone: m.timeZone,
      })
      const json = await postSms(
        c.authKey,
        {
          template_id: c.templates[m.event],
          short_url: '0',
          recipients: [{ mobiles, ...vars }],
        },
        { bookingId: m.bookingId, phone: m.phone },
      )
      return { providerMessageId: idOf(json) }
    },
  }
}
