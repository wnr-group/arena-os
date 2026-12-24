/**
 * Booking SMS: the phone rules, the five template variables, and the exact
 * request MSG91's Flow API receives. Pure — a stubbed fetch, no network, no DB.
 *
 *   npm run test:msg91-sms
 */
export {} // a module, so its helpers do not collide with other scripts

let passed = 0
let failed = 0
function check(label: string, cond: boolean, detail?: unknown) {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${!cond && detail !== undefined ? `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`)
  if (cond) passed++
  else failed++
}

async function main() {
  const { buildVars, formatSmsDateTime, maskPhone, normalizePhone, renderSmsText, smsVar } = await import('../lib/messaging/text')
  const { createMsg91Provider } = await import('../lib/messaging/msg91')
  const { MessagingSendError } = await import('../lib/messaging/provider')
  type Input = Parameters<typeof buildVars>[0]
  type Outbound = import('../lib/messaging/provider').OutboundMessage

  const base: Input = {
    customerName: 'Santu',
    bookingRef: 'BK-20261218-001',
    venueName: 'Playzone',
    city: 'Chennai',
    resources: ['PS5 Station 1'],
    startsAt: new Date('2026-12-18T13:00:00Z'), // 6:30 PM IST
    endsAt: new Date('2026-12-18T14:00:00Z'), // 7:30 PM IST
    timeZone: 'Asia/Kolkata',
  }
  const vars = (o: Partial<Input> = {}) => buildVars({ ...base, ...o })
  const chars = (s: string) => Array.from(s).length

  // ── normalizePhone ──────────────────────────────────────────────────────────
  check('10 digits get 91', normalizePhone('9876543210') === '919876543210')
  check('spaces, dashes and + are stripped', normalizePhone('+91 98765-43210') === '919876543210')
  check('a leading 0 is stripped', normalizePhone('09876543210') === '919876543210')
  check('12 digits starting 91 are kept', normalizePhone('919876543210') === '919876543210')
  check('E.164 is accepted', normalizePhone('+919876543210') === '919876543210')
  check('0091… trunk form is accepted', normalizePhone('00919876543210') === '919876543210')
  check('too short is refused', normalizePhone('98765') === null)
  check('11 digits is refused', normalizePhone('98765432101') === null)
  check('12 digits NOT starting 91 is refused', normalizePhone('449876543210') === null)
  check('empty / null / undefined are refused', normalizePhone('') === null && normalizePhone(null) === null && normalizePhone(undefined) === null)
  check('a phone is masked to its last 4 digits', maskPhone('919876543210') === '******3210' && !maskPhone('+91 98765 43210').includes('98765'))

  // ── var1: first name ────────────────────────────────────────────────────────
  check('var1: the sample name', vars().var1 === 'Santu')
  check('var1: first word only', vars({ customerName: 'Santu Pramanik' }).var1 === 'Santu')
  check('var1: all lower case → Santu', vars({ customerName: 'santu' }).var1 === 'Santu')
  check('var1: all upper case → Santu', vars({ customerName: 'SANTU KUMAR' }).var1 === 'Santu')
  check('var1: mixed case is left as typed', vars({ customerName: 'McDonald' }).var1 === 'McDonald' && vars({ customerName: 'DeShawn' }).var1 === 'DeShawn')
  check('var1: blank → Customer', vars({ customerName: '   ' }).var1 === 'Customer' && vars({ customerName: '' }).var1 === 'Customer' && vars({ customerName: null }).var1 === 'Customer')
  check('var1: a newline is not kept', !/[\r\n]/.test(vars({ customerName: 'Santu\nKumar' }).var1))
  check('var1: a very long name is cut to 40', chars(vars({ customerName: 'A'.repeat(100) }).var1) === 40)

  // ── var2: booking number ────────────────────────────────────────────────────
  check('var2: the booking number', vars().var2 === 'BK-20261218-001')
  check('var2: whitespace trimmed and collapsed', vars({ bookingRef: '  BK   1 \n 2 ' }).var2 === 'BK 1 2')
  check('var2: missing → "-"', vars({ bookingRef: '' }).var2 === '-')

  // ── var3: "venue, city" ─────────────────────────────────────────────────────
  check('var3: venue, city', vars().var3 === 'Playzone, Chennai')
  check('var3: no city → venue only', vars({ city: null }).var3 === 'Playzone' && vars({ city: '' }).var3 === 'Playzone' && vars({ city: '   ' }).var3 === 'Playzone')
  const longVenue = 'The Extraordinarily Long Named Gaming Lounge And Sports Bar'
  const long3 = vars({ venueName: longVenue }).var3
  check('var3: too long → the NAME is shortened, the city is whole', chars(long3) <= 40 && long3.endsWith(', Chennai') && long3.startsWith('The Extraordinarily'), long3)
  check('var3: exactly 40 characters when the name had to be cut', chars(long3) === 40 || chars(long3) === 39, long3)
  check('var3: no ellipsis character is added', !/[…]|\.\.\./.test(long3), long3)
  check('var3: the cut name does not end in a space', !/ , /.test(long3), long3)
  const fits = vars({ venueName: 'A'.repeat(30), city: 'Pune' }).var3 // 30 + 2 + 4 = 36
  check('var3: fits → nothing is cut', fits === `${'A'.repeat(30)}, Pune`, fits)
  const longCity = 'Thiruvananthapuram District Headquarters Area' // 45 chars
  const lc = vars({ city: longCity }).var3
  check('var3: a city too long for any name is the only thing sent, within 40', chars(lc) <= 40 && lc.startsWith('Thiruvananthapuram'), lc)
  check('var3: venue only, but too long → cut to 40', chars(vars({ venueName: 'B'.repeat(80), city: null }).var3) === 40)
  check('var3: venue blank → the city alone', vars({ venueName: '', city: 'Chennai' }).var3 === 'Chennai')
  check('var3: a name of surrogate pairs is never split', !/[\ud800-\udbff](?![\udc00-\udfff])/.test(vars({ venueName: '🎮'.repeat(60) }).var3))

  // ── var4: resource ──────────────────────────────────────────────────────────
  check('var4: one resource', vars().var4 === 'PS5 Station 1')
  check('var4: several → first +N', vars({ resources: ['PS5 Station 1', 'PS5 Station 2', 'PS5 Station 3'] }).var4 === 'PS5 Station 1 +2')
  check('var4: the same resource twice counts once', vars({ resources: ['Table 4', 'Table 4'] }).var4 === 'Table 4')
  const long4 = vars({ resources: ['X'.repeat(60), 'Y', 'Z'] }).var4
  check('var4: a long first name is cut so " +N" still fits in 40', chars(long4) === 40 && long4.endsWith(' +2'), long4)
  check('var4: none → "-"', vars({ resources: [] }).var4 === '-' && vars({ resources: ['', '  '] }).var4 === '-')

  // ── var5: date and time ─────────────────────────────────────────────────────
  check('var5: the sample', vars().var5 === '18 Dec 2026, 6:30 to 7:30 PM', vars().var5)
  check(
    'var5: AM to PM writes both',
    vars({ startsAt: new Date('2026-12-18T06:00:00Z'), endsAt: new Date('2026-12-18T07:00:00Z') }).var5 === '18 Dec 2026, 11:30 AM to 12:30 PM',
    vars({ startsAt: new Date('2026-12-18T06:00:00Z'), endsAt: new Date('2026-12-18T07:00:00Z') }).var5,
  )
  check('var5: both in the morning writes AM once', vars({ startsAt: new Date('2026-12-18T04:30:00Z'), endsAt: new Date('2026-12-18T05:30:00Z') }).var5 === '18 Dec 2026, 10:00 to 11:00 AM', vars({ startsAt: new Date('2026-12-18T04:30:00Z'), endsAt: new Date('2026-12-18T05:30:00Z') }).var5)
  check('var5: no end (open tab) → start only', vars({ endsAt: null }).var5 === '18 Dec 2026, 6:30 PM', vars({ endsAt: null }).var5)
  check('var5: an end that is not after the start is ignored', vars({ endsAt: base.startsAt }).var5 === '18 Dec 2026, 6:30 PM')
  check(
    'var5: shown in the tenant timezone, not UTC',
    formatSmsDateTime(new Date('2026-12-18T20:00:00Z'), null, 'Asia/Kolkata') === '19 Dec 2026, 1:30 AM' &&
      formatSmsDateTime(new Date('2026-12-18T20:00:00Z'), null, 'UTC') === '18 Dec 2026, 8:00 PM',
  )
  check('var5: a bad timezone falls back to Asia/Kolkata', formatSmsDateTime(base.startsAt, null, 'Not/AZone') === '18 Dec 2026, 6:30 PM')
  check('var5: single-digit day has no leading zero', formatSmsDateTime(new Date('2026-09-05T13:00:00Z'), null, 'Asia/Kolkata') === '5 Sep 2026, 6:30 PM', formatSmsDateTime(new Date('2026-09-05T13:00:00Z'), null, 'Asia/Kolkata'))
  check('var5: midnight is 12:xx AM', formatSmsDateTime(new Date('2026-12-18T18:40:00Z'), null, 'Asia/Kolkata') === '19 Dec 2026, 12:10 AM', formatSmsDateTime(new Date('2026-12-18T18:40:00Z'), null, 'Asia/Kolkata'))
  check(
    'var5: running past midnight writes both times with their periods',
    vars({ startsAt: new Date('2026-12-18T17:30:00Z'), endsAt: new Date('2026-12-18T19:30:00Z') }).var5 === '18 Dec 2026, 11:00 PM to 1:00 AM',
    vars({ startsAt: new Date('2026-12-18T17:30:00Z'), endsAt: new Date('2026-12-18T19:30:00Z') }).var5,
  )

  // ── every variable, for hostile input ───────────────────────────────────────
  const nasty = vars({
    customerName: 'x'.repeat(200),
    bookingRef: 'r\n'.repeat(100),
    venueName: 'v\t'.repeat(100),
    city: 'c '.repeat(50),
    resources: ['q\r\n'.repeat(80), 'b'],
  })
  check('every var is non-empty, one line and at most 40 characters', Object.values(nasty).every((x) => x.length > 0 && chars(x) <= 40 && !/[\r\n\t]/.test(x)), nasty)
  check('smsVar: missing → fallback', smsVar(null) === '-' && smsVar(undefined) === '-' && smsVar('  ', 'x') === 'x')
  check('smsVar: cuts to 40 and trims the cut', smsVar(`${'a'.repeat(39)} b`) === 'a'.repeat(39))

  // ── the message the customer reads ──────────────────────────────────────────
  check(
    'confirmed text',
    renderSmsText('confirmed', vars()) ===
      'Dear Santu, thank you for booking with us. Your booking BK-20261218-001 at Playzone, Chennai for PS5 Station 1 on 18 Dec 2026, 6:30 to 7:30 PM is confirmed. Please show this booking ID at the venue for check-in. - ArenaOS',
    renderSmsText('confirmed', vars()),
  )
  check(
    'cancelled text',
    renderSmsText('cancelled', vars()) ===
      'Dear Santu, your booking BK-20261218-001 at Playzone, Chennai for PS5 Station 1 on 18 Dec 2026, 6:30 to 7:30 PM has been cancelled. This slot is no longer reserved. Please contact the venue for any queries. - ArenaOS',
    renderSmsText('cancelled', vars()),
  )

  // ── the City setting (validation) ──────────────────────────────────────────
  const { businessProfileSchema, cityError, cleanCity, MAX_CITY_LENGTH } = await import('../lib/settings/business-profile')
  const profile = { invoicePrefix: 'INV', whatsappGroupEnabled: false, googleReviewEnabled: false }
  const parseCity = (city: string | null | undefined) => businessProfileSchema.safeParse({ ...profile, city })
  const savedCity = (city: string | null | undefined) => {
    const r = parseCity(city)
    return r.success ? r.data.city : 'REFUSED'
  }
  check('city: blank is allowed and stored as null', cityError('') === null && cityError('   ') === null && cleanCity('   ') === null && savedCity('  ') === null)
  check('city: omitted stays undefined (the stored city is left alone)', savedCity(undefined) === undefined)
  check('city: trimmed and spaces collapsed', savedCity('  New    Delhi ') === 'New Delhi')
  check('city: dots, hyphens and apostrophes are allowed', ['St. Louis', 'Port-Blair', "Sa'a", 'Chennai'].every((c) => cityError(c) === null))
  check('city: non-Latin letters are allowed', cityError('चेन्नई') === null && cityError('சென்னை') === null)
  check('city: digits, symbols and emoji are refused', ['Chennai 600002', 'Pune!', 'A_B', 'C,D', '🎮', '<b>x</b>'].every((c) => cityError(c) !== null && !parseCity(c).success))
  check('city: 60 characters is the most', cityError('a'.repeat(MAX_CITY_LENGTH)) === null && cityError('a'.repeat(MAX_CITY_LENGTH + 1)) !== null && !parseCity('a'.repeat(61)).success)

  // ── the request MSG91 receives ──────────────────────────────────────────────
  const AUTH = 'authkey-1234567890-secret'
  const env = {
    MSG91_AUTH_KEY: AUTH,
    MSG91_SMS_TEMPLATE_CONFIRMED: 'tpl-confirmed',
    MSG91_SMS_TEMPLATE_CANCELLED: 'tpl-cancelled',
  } as unknown as NodeJS.ProcessEnv
  const message = (o: Partial<Outbound> = {}): Outbound => ({
    phone: '+91 98765 43210',
    event: 'confirmed',
    businessName: 'Playzone',
    bookingRef: 'BK-20261218-001',
    when: '18 Dec, 6:30 PM',
    bookingId: 'booking-uuid-1',
    customerName: 'Santu',
    city: 'Chennai',
    resources: ['PS5 Station 1'],
    startsAt: base.startsAt,
    endsAt: base.endsAt,
    timeZone: 'Asia/Kolkata',
    clientRef: 'message-log-id-1',
    ...o,
  })

  type Captured = { url: string; headers: Record<string, string>; body: Record<string, unknown> }
  let captured: Captured[] = []
  let reply: { status: number; body: unknown } | 'network' = { status: 200, body: { type: 'success', message: 'req-abc' } }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    captured.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body: JSON.parse(String(init?.body)) })
    if (reply === 'network') throw new TypeError('fetch failed')
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch

  // Capture log lines so the privacy rules can be checked.
  const logged: string[] = []
  const realLog = { info: console.info, warn: console.warn, error: console.error }
  const grab = (...a: unknown[]) => void logged.push(a.map(String).join(' '))
  console.info = grab
  console.warn = grab
  console.error = grab

  try {
    const p = createMsg91Provider(env)
    check('SMS is configured with just the key and the two template ids', p.isConfigured('sms') === true)
    check('…and WhatsApp is not, without its own settings', p.isConfigured('whatsapp') === false)
    check('SMS is not configured without a template id', createMsg91Provider({ ...env, MSG91_SMS_TEMPLATE_CANCELLED: '' }).isConfigured('sms') === false)
    check('SMS is not configured without the key', createMsg91Provider({ ...env, MSG91_AUTH_KEY: '' }).isConfigured('sms') === false)

    const sent = await p.sendSms(message())
    check('one request to the Flow API', captured.length === 1 && captured[0].url === 'https://control.msg91.com/api/v5/flow/', captured[0]?.url)
    check('the auth key is in the authkey header', captured[0].headers.authkey === AUTH)
    check(
      'the body is exactly { template_id, short_url, recipients }',
      JSON.stringify(Object.keys(captured[0].body)) === JSON.stringify(['template_id', 'short_url', 'recipients']),
      Object.keys(captured[0].body),
    )
    check(
      'the body carries the confirmed template, short_url "0" and the five variables',
      JSON.stringify(captured[0].body) ===
        JSON.stringify({
          template_id: 'tpl-confirmed',
          short_url: '0',
          recipients: [
            {
              mobiles: '919876543210',
              var1: 'Santu',
              var2: 'BK-20261218-001',
              var3: 'Playzone, Chennai',
              var4: 'PS5 Station 1',
              var5: '18 Dec 2026, 6:30 to 7:30 PM',
            },
          ],
        }),
      captured[0].body,
    )
    check('no sender, entity id or crqid is sent', !/sender|entity|crqid/i.test(JSON.stringify(captured[0].body)))
    check('success returns the id MSG91 gave', sent.providerMessageId === 'req-abc')

    captured = []
    await p.sendSms(message({ event: 'cancelled' }))
    check('a cancellation uses the cancelled template', captured[0].body.template_id === 'tpl-cancelled')

    // failures
    const fails = async (r: typeof reply) => {
      reply = r
      try {
        await p.sendSms(message())
        return 'sent'
      } catch (e) {
        return e instanceof MessagingSendError ? e.code : 'other'
      }
    }
    check('HTTP 200 with type "error" is a failure', (await fails({ status: 200, body: { type: 'error', message: 'Template not found' } })) === 'rejected')
    check('HTTP 200 without type "success" is a failure', (await fails({ status: 200, body: { message: 'req-x' } })) === 'rejected')
    check('HTTP 401 is a failure', (await fails({ status: 401, body: { type: 'error' } })) === 'rejected')
    check('HTTP 202 is not the success the spec asks for', (await fails({ status: 202, body: { type: 'success', message: 'r' } })) === 'rejected')
    check('HTTP 500 is retriable (unreachable)', (await fails({ status: 500, body: {} })) === 'unreachable')
    check('HTTP 429 is retriable (unreachable)', (await fails({ status: 429, body: {} })) === 'unreachable')
    check('a network error is unreachable', (await fails('network')) === 'unreachable')
    reply = { status: 200, body: { type: 'success', message: 'req-abc' } }
    check('success with no message id is a failure', (await fails({ status: 200, body: { type: 'success' } })) === 'rejected')

    // a number we cannot send to
    captured = []
    reply = { status: 200, body: { type: 'success', message: 'req-abc' } }
    let code = 'sent'
    try {
      await p.sendSms(message({ phone: '12345' }))
    } catch (e) {
      code = e instanceof MessagingSendError ? e.code : 'other'
    }
    check('a number that is not 10 digits is not sent: bad_phone, no request', code === 'bad_phone' && captured.length === 0, { code, requests: captured.length })

    // logging
    logged.length = 0
    reply = { status: 200, body: { type: 'success', message: 'req-abc' } }
    await p.sendSms(message())
    const okLine = logged.join('\n')
    check('a send is logged with the booking id, status and response', okLine.includes('booking=booking-uuid-1') && okLine.includes('status=200') && okLine.includes('req-abc'), okLine)
    check('…the phone is masked to its last 4 digits', okLine.includes('******3210') && !/9876543210|98765 43210|919876543210/.test(okLine), okLine)
    check('…the auth key is never logged', !okLine.includes(AUTH))

    logged.length = 0
    reply = { status: 401, body: { type: 'error', message: `Invalid authkey ${AUTH}` } }
    await fails(reply)
    const badLine = logged.join('\n')
    check('a failure is logged with its status and response', badLine.includes('status=401') && badLine.includes('Invalid authkey'), badLine)
    check('…even when MSG91 echoes the key, it is redacted', !badLine.includes(AUTH) && badLine.includes('[redacted]'), badLine)

    logged.length = 0
    await fails('network')
    check('a network failure is logged without the phone number', logged.join('\n').includes('booking=booking-uuid-1') && !/9876543210/.test(logged.join('\n')))
  } finally {
    globalThis.fetch = realFetch
    console.info = realLog.info
    console.warn = realLog.warn
    console.error = realLog.error
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
