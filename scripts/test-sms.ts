/**
 * Sends each booking SMS template ONCE to a phone number, through the real MSG91
 * Flow API, so the wording and variables can be checked on a handset.
 *
 *   npm run test:sms -- 9876543210
 *   npm run test:sms -- 9876543210 --dry-run      (print only; nothing is sent)
 *
 * The phone is the first argument: 10 digits, or with 91 / +91. Reads
 * MSG91_AUTH_KEY, MSG91_SMS_TEMPLATE_CONFIRMED and MSG91_SMS_TEMPLATE_CANCELLED
 * from .env.local / .env. Both messages are real SMS (they cost MSG91 credit) and
 * bypass the venue's credit balance — this talks to the gateway directly.
 *
 * Sample values: Santu, BK-20261218-001, "Playzone, Chennai", PS5 Station 1,
 * 18 Dec 2026, 6:30 to 7:30 PM.
 */
import { loadEnv } from './env'

async function main() {
  loadEnv()
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const phone = args.find((a) => !a.startsWith('--'))
  if (!phone) {
    console.error('Usage: npm run test:sms -- <phone> [--dry-run]\n  e.g. npm run test:sms -- 9876543210')
    process.exit(2)
  }

  const { buildVars, maskPhone, normalizePhone, renderSmsText } = await import('../lib/messaging/text')
  const { createMsg91Provider } = await import('../lib/messaging/msg91')
  type Outbound = import('../lib/messaging/provider').OutboundMessage

  if (!normalizePhone(phone)) {
    console.error(`"${phone}" is not a number we can send to (10 digits, or 91 + 10 digits).`)
    process.exit(2)
  }

  const sample = {
    customerName: 'Santu',
    bookingRef: 'BK-20261218-001',
    businessName: 'Playzone',
    city: 'Chennai',
    resources: ['PS5 Station 1'],
    startsAt: new Date('2026-12-18T13:00:00Z'), // 18 Dec 2026, 6:30 PM IST
    endsAt: new Date('2026-12-18T14:00:00Z'), // 7:30 PM IST
    timeZone: 'Asia/Kolkata',
  }

  const provider = createMsg91Provider()
  if (!dryRun && !provider.isConfigured('sms')) {
    console.error('SMS is not configured: set MSG91_AUTH_KEY, MSG91_SMS_TEMPLATE_CONFIRMED and MSG91_SMS_TEMPLATE_CANCELLED.')
    process.exit(1)
  }

  console.log(`To ${maskPhone(phone)}${dryRun ? '  (dry run — nothing is sent)' : ''}\n`)
  let failures = 0
  for (const event of ['confirmed', 'cancelled'] as const) {
    const message: Outbound = {
      phone,
      event,
      businessName: sample.businessName,
      bookingRef: sample.bookingRef,
      when: '18 Dec, 6:30 PM',
      bookingId: 'test-sms-script',
      customerName: sample.customerName,
      city: sample.city,
      resources: sample.resources,
      startsAt: sample.startsAt,
      endsAt: sample.endsAt,
      timeZone: sample.timeZone,
    }
    const vars = buildVars({ ...message, venueName: message.businessName })
    console.log(`── ${event} ──`)
    console.log(vars)
    console.log(`Text: ${renderSmsText(event, vars)}`)
    if (dryRun) {
      console.log('')
      continue
    }
    try {
      const r = await provider.sendSms(message)
      console.log(`Sent. MSG91 request id: ${r.providerMessageId}\n`)
    } catch (e) {
      failures++
      console.error(`FAILED: ${e instanceof Error ? `${e.name} ${(e as { code?: string }).code ?? ''} ${e.message}` : 'unknown error'}\n`)
    }
  }
  process.exit(failures ? 1 : 0)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
