/**
 * The messaging sweep's cron: its schedule in vercel.json and the CRON_SECRET guard.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-sweep-cron.ts
 *
 * No database: every request here is refused before the sweep runs.
 */
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'

let pass = 0
let fail = 0
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${cond ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (cond) pass++
  else fail++
}

async function main() {
  const cfg = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }
  const entries = cfg.crons.filter((c) => c.path === '/api/cron/sweep-messages')
  check('the sweep is scheduled exactly once', entries.length === 1)
  check('…every five minutes', entries[0]?.schedule === '*/5 * * * *', entries[0])

  const { GET, POST } = await import('../app/api/cron/sweep-messages/route')
  const call = (fn: typeof GET, headers: Record<string, string> = {}) =>
    fn(new NextRequest('http://localhost/api/cron/sweep-messages', { method: 'GET', headers })).then((r) => r.status)

  delete process.env.CRON_SECRET
  check('no CRON_SECRET configured: 503, never falls open', (await call(GET, { authorization: 'Bearer x' })) === 503)
  process.env.CRON_SECRET = 'cron_test_secret'
  check('no Authorization header: 401', (await call(GET)) === 401)
  check('wrong bearer: 401', (await call(GET, { authorization: 'Bearer nope' })) === 401)
  check('wrong bearer on POST: 401', (await call(POST, { authorization: 'Bearer nope' })) === 401)
  check('the secret without the Bearer scheme: 401', (await call(GET, { authorization: 'cron_test_secret' })) === 401)

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
