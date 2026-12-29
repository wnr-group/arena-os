import { NextResponse, type NextRequest } from 'next/server'
import { destroySession } from '@/lib/auth/session'
import { currentTenantSlug } from '@/lib/tenant/context'
import { publicTenantUrl, sameHostUrl } from '@/lib/tenant/subdomain'

/**
 * The root-domain half of signing out of a workspace.
 *
 * Sessions are host-only cookies (see lib/auth/handoff.ts), so signing in leaves TWO sessions: one on the root domain
 * (the landing page) and one on the workspace subdomain. Signing out on the subdomain can only clear its own cookie —
 * a subdomain cannot touch the root domain's — so signOut() sends the browser here to clear the other one.
 *
 * `from` is only ever a slug, validated against the slug alphabet and turned into a URL by publicTenantUrl(), so this
 * cannot be steered to an arbitrary host. Ignored on a subdomain: only the root domain has this session to end.
 */
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  if (await currentTenantSlug()) return NextResponse.redirect(sameHostUrl(request.headers, '/login?signedout=1', request.nextUrl.host))

  await destroySession()

  const from = request.nextUrl.searchParams.get('from')
  const res = NextResponse.redirect(
    from && /^[a-z0-9-]{1,63}$/.test(from) ? publicTenantUrl(from, '/login?signedout=1') : sameHostUrl(request.headers, '/?signedout=1', request.nextUrl.host),
  )
  res.headers.set('Cache-Control', 'no-store')
  return res
}
