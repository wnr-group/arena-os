import { NextResponse, type NextRequest } from 'next/server'
import { createSession } from '@/lib/auth/session'
import { redeemHandoff } from '@/lib/auth/handoff'
import { currentTenantSlug } from '@/lib/tenant/context'
import { sameHostUrl } from '@/lib/tenant/subdomain'
import { rateLimit } from '@/lib/security/rate-limit'
import { ipFromHeaders } from '@/lib/security/ip'

/**
 * Redeems a cross-subdomain handoff token (lib/auth/handoff.ts): the last hop of "create your workspace →
 * you are in your dashboard" with no second login. Only meaningful on a workspace subdomain — on the root
 * domain there is no tenant to bind the token to, so it is refused like any bad token.
 *
 * proxy.ts treats /auth/* as an unauthenticated route, which is exactly what this is: the visitor has no
 * session on this host yet.
 *
 * Every failure looks the same (back to the login page) so the response says nothing about WHY.
 */
export const dynamic = 'force-dynamic'

function noStore(res: NextResponse): NextResponse {
  res.headers.set('Cache-Control', 'no-store')
  // The token is in this URL: never leak it onward through a Referer header.
  res.headers.set('Referrer-Policy', 'no-referrer')
  return res
}

export async function GET(request: NextRequest) {
  // Built from the Host header (not nextUrl, which reflects the server's own address) so the redirect stays on the
  // workspace the visitor is on — the session cookie created below is host-only.
  const to = (pathname: string) => noStore(NextResponse.redirect(sameHostUrl(request.headers, pathname, request.nextUrl.host)))
  const fail = () => to('/login')

  if (!rateLimit(`handoff:${ipFromHeaders(request.headers)}`, 30, 10 * 60_000).ok) return fail()

  const slug = await currentTenantSlug()
  const token = request.nextUrl.searchParams.get('token')
  if (!slug || !token) return fail()

  const redeemed = await redeemHandoff(token, slug)
  if (!redeemed) return fail()

  await createSession(redeemed.userId)
  return to('/dashboard')
}
