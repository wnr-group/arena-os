/**
 * Regression: the Razorpay customer-create call must hit Razorpay's own
 * `POST /v1/customers`. It once went to `/dashboard/customers` — the staff UI
 * route — after a route-nesting sweep rewrote the string, which made every
 * tenant subscribe fail at the gateway.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs scripts/test-razorpay-customer-url.ts
 *
 * No database and no network: `fetch` is stubbed.
 */
let pass = 0,
  fail = 0
const check = (l: string, c: boolean) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}`)
  if (c) pass++
  else fail++
}

async function main() {
  const { createRazorpayCustomer } = await import('../lib/platform/billing/razorpay-subscriptions')

  const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: JSON.parse(String(init?.body ?? '{}')),
    })
    return new Response(JSON.stringify({ id: 'cust_test123', email: 'owner@example.com' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const result = await createRazorpayCustomer(
      { keyId: 'rzp_test_key', keySecret: 'not-a-real-secret' } as never,
      { name: 'Test Venue', email: 'owner@example.com' },
    )

    check('exactly one request was made', calls.length === 1)
    check('URL is https://api.razorpay.com/v1/customers', calls[0]?.url === 'https://api.razorpay.com/v1/customers')
    check('URL is not the staff dashboard route', !calls[0]?.url.includes('/dashboard'))
    check('method is POST', calls[0]?.method === 'POST')
    check('fail_existing is "0" (idempotent)', calls[0]?.body.fail_existing === '0')
    check('returns the customer id', result.id === 'cust_test123')
  } finally {
    globalThis.fetch = realFetch
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
