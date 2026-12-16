/**
 * The MSG91 delivery-callback webhook authenticates with a shared secret in a
 * HEADER, never the query string (a URL lands in access logs).
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-msg91-webhook-auth.ts
 *
 * No database: every request here carries an empty callback body, which is
 * authenticated and then parses to zero updates, so nothing is read or written.
 */
import { NextRequest } from 'next/server'

let pass = 0
let fail = 0
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${cond ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (cond) pass++
  else fail++
}

async function main() {
  const SECRET = 'whsec_test_not_a_real_secret'
  process.env.MSG91_WEBHOOK_SECRET = SECRET
  const { POST } = await import('../app/api/webhooks/msg91/route')

  const call = async (url: string, headers: Record<string, string> = {}) => {
    const res = await POST(
      new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }),
    )
    return res.status
  }
  const base = 'http://localhost/api/webhooks/msg91'

  check('no secret at all: 401', (await call(base)) === 401)
  check('x-webhook-token header with the secret: accepted', (await call(base, { 'x-webhook-token': SECRET })) === 200)
  check('Authorization: Bearer with the secret: accepted', (await call(base, { authorization: `Bearer ${SECRET}` })) === 200)
  check('a wrong header token: 401', (await call(base, { 'x-webhook-token': 'nope' })) === 401)
  check('a wrong bearer token: 401', (await call(base, { authorization: 'Bearer nope' })) === 401)
  check('the secret in the query string is NOT accepted: 401', (await call(`${base}?token=${SECRET}`)) === 401)
  check('…even alongside a wrong header', (await call(`${base}?token=${SECRET}`, { 'x-webhook-token': 'nope' })) === 401)

  delete process.env.MSG91_WEBHOOK_SECRET
  check('no secret configured: refused even with a header (fail closed)', (await call(base, { 'x-webhook-token': SECRET })) === 401)

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
