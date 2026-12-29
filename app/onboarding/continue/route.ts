import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUser } from '@/lib/auth/session'
import { handoffUrl, mintHandoff } from '@/lib/auth/handoff'
import { resolveOnboardingFor } from '@/lib/onboarding/service'
import { pathForDestination } from '@/lib/onboarding/state'
import { currentTenantSlug } from '@/lib/tenant/context'
import { sameHostUrl } from '@/lib/tenant/subdomain'

/**
 * "Take me where I belong." The one door the rest of the app uses after sign-in, on the root domain:
 *
 *   workspace exists → mint a handoff and go straight to its dashboard on its own subdomain (no second login)
 *   business saved   → the review-and-create step
 *   nothing saved    → the business-details step
 *
 * A route handler rather than a page because minting a token is a write, and a page render must not write.
 * The destination comes from the database (lib/onboarding/state.ts), never from the query string, so there is no
 * redirect parameter to abuse.
 */
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const to = (pathname: string) => NextResponse.redirect(sameHostUrl(request.headers, pathname, request.nextUrl.host))

  // On a workspace subdomain there is nothing to resolve: the dashboard is the answer (its own guard handles sign-in).
  if (await currentTenantSlug()) return to('/dashboard')

  const user = await getCurrentUser()
  if (!user) return to('/login')

  const dest = await resolveOnboardingFor(user)
  if (dest.step === 'dashboard') {
    const token = await mintHandoff({ userId: user.id, tenantId: dest.tenantId })
    const res = NextResponse.redirect(handoffUrl(dest.slug, token))
    res.headers.set('Cache-Control', 'no-store')
    return res
  }
  return to(pathForDestination(dest))
}
