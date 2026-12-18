import 'server-only'
import type { MessageChannel, MessageEvent } from './channels'
import { MessagingSendError, type MessagingProvider, type OutboundMessage } from './provider'
import { buildSmsText, whatsappName } from './text'

/**
 * MSG91 delivery of booking messages: WhatsApp template messages and DLT SMS.
 *
 * Same ground rules as lib/otp/msg91.ts — plain `fetch`, the auth key only ever
 * in a request header, and nothing here logs the key, a phone number or message
 * text. Everything comes from the environment and FAILS CLOSED: a channel with
 * any missing setting reports `isConfigured() === false` and the sender skips
 * it rather than sending something half-formed.
 *
 *   MSG91_AUTH_KEY                      shared with the OTP flow
 *   MSG91_WA_NUMBER                     the integrated WhatsApp business number
 *   MSG91_WA_NAMESPACE                  the WhatsApp template namespace
 *   MSG91_WA_TEMPLATE_CONFIRMED / _CANCELLED
 *   MSG91_SMS_SENDER                    the 6-character DLT header
 *   MSG91_SMS_ENTITY_ID                 the DLT principal-entity id
 *   MSG91_SMS_TEMPLATE_CONFIRMED / _CANCELLED   MSG91 flow ids of the DLT templates
 *
 * ── Verify before go-live ───────────────────────────────────────────────────
 * Request/response shapes follow MSG91's v5 docs for the bulk WhatsApp endpoint
 * and the Flow SMS API; WhatsApp body variables are body_1..3 (business
 * name, booking number, date/time) and SMS flow variables are var1..3 (booking
 * number, business name, date/time) — both must match the approved templates.
 * The DLT entity id is required config (the operator links it to the flow in
 * MSG91's panel) but MSG91's flow API takes no entity id in the request, so it
 * is not sent; confirm that against the account's setup.
 */

const WA_URL = 'https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/'
const SMS_URL = 'https://control.msg91.com/api/v5/flow/'
const TIMEOUT_MS = 6_000

type Env = NodeJS.ProcessEnv

const get = (env: Env, k: string) => env[k]?.trim() || null

type WaConfig = { authKey: string; number: string; namespace: string; templates: Record<MessageEvent, string> }
type SmsConfig = {
  authKey: string
  sender: string
  entityId: string
  templates: Record<MessageEvent, string>
}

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
  const sender = get(env, 'MSG91_SMS_SENDER')
  const entityId = get(env, 'MSG91_SMS_ENTITY_ID')
  const confirmed = get(env, 'MSG91_SMS_TEMPLATE_CONFIRMED')
  const cancelled = get(env, 'MSG91_SMS_TEMPLATE_CANCELLED')
  if (!authKey || !sender || !entityId || !confirmed || !cancelled) return null
  return { authKey, sender, entityId, templates: { confirmed, cancelled } }
}

/** MSG91 wants digits only, country code first. */
function mobile(e164: string): string {
  if (!/^\+[1-9][0-9]{7,14}$/.test(e164)) throw new MessagingSendError('bad_phone', 'Recipient is not an E.164 number.')
  return e164.slice(1)
}

async function post(url: string, authKey: string, body: unknown): Promise<Record<string, unknown>> {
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
  if (res.status >= 500 || res.status === 429) {
    throw new MessagingSendError('unreachable', `MSG91 answered ${res.status}.`)
  }
  if (!res.ok) {
    // Do not echo the gateway's text: auth errors can quote part of the key.
    throw new MessagingSendError('rejected', `MSG91 rejected the request (${res.status}).`)
  }
  // MSG91 answers 200 with an error payload for several real failures.
  const failed = json.type === 'error' || json.status === 'fail' || json.status === 'error'
  if (failed) throw new MessagingSendError('rejected', 'MSG91 did not accept the message.')
  return json
}

/**
 * MSG91's CRQID: a caller-chosen id (top level of the request) that comes back
 * as-is in delivery reports and webhooks. Alphanumerics plus _ . - only, 80 max.
 * Whether MSG91 honours it on these two endpoints is unverified — see
 * docs/messaging-rollout.md — so nothing relies on it being echoed yet.
 */
function crqid(m: OutboundMessage): { crqid?: string } {
  return m.clientRef && /^[A-Za-z0-9_.-]{1,80}$/.test(m.clientRef) ? { crqid: m.clientRef } : {}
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
      // The template text is fixed at the operator; what we control is that the
      // name variable is short enough for the message to stay one segment.
      const { businessName } = buildSmsText(m.event, m)
      const json = await post(SMS_URL, c.authKey, {
        ...crqid(m),
        template_id: c.templates[m.event],
        sender: c.sender,
        short_url: '0',
        recipients: [{ mobiles: mobile(m.phone), var1: m.bookingRef, var2: businessName, var3: m.when }],
      })
      return { providerMessageId: idOf(json) }
    },
  }
}
