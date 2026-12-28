import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/session'
import { currentTenantSlug } from '@/lib/tenant/context'
import { safeNext } from '@/lib/auth/next'
import { ONBOARDING_PATHS } from '@/lib/onboarding/state'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from './LoginForm'

/**
 * The staff sign-in page.
 *
 * ── WHY THIS IS A SERVER COMPONENT ──────────────────────────────────────────
 *
 * Someone already signed in has no business seeing a sign-in form. They used
 * to: pressing Back from the dashboard landed here, showed the form, and Back
 * again returned to the dashboard — which reads like the session is being
 * bypassed even though it never was. (It was not: the session stayed valid the
 * whole time, so returning to the dashboard was correct. What was wrong is
 * that this page rendered at all.)
 *
 * Half the fix is in lib/actions/auth.ts, which now REPLACES this entry in the
 * history stack instead of pushing past it, so Back from the dashboard skips
 * it. This is the other half, and the durable one: the check runs however the
 * page is reached — Back, a bookmark, a typed URL, a restored tab.
 *
 * The test is `getCurrentUser()`, the real session lookup, NOT the cookie
 * presence check proxy.ts uses for routing. A stale or revoked cookie must
 * still get the form rather than be bounced to a dashboard that would only
 * send it back here.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next)
  const user = await getCurrentUser()
  if (user) {
    // Same destination the login action itself picks: a tenant subdomain goes
    // to the workspace, the root/admin domain to the platform panel.
    const slug = await currentTenantSlug()
    redirect(slug ? '/dashboard' : (next ?? (user.isPlatformAdmin ? '/admin' : ONBOARDING_PATHS.continue)))
  }

  const onTenant = !!(await currentTenantSlug())

  return (
    <AuthShell
      variant="signin"
      // Sign-up lives on the root domain only (it 404s on a tenant subdomain), so the link is hidden there.
      topRight={
        onTenant ? undefined : (
          <>
            New to Arena OS?{' '}
            <Link href={next ? '/signup?demo=1' : '/signup'} className="font-semibold text-foreground hover:underline">
              Create an account
            </Link>
          </>
        )
      }
    >
      <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight">Welcome back</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Sign in to run your venue.</p>

      <div className="mt-6">
        <LoginForm next={next} />
      </div>
    </AuthShell>
  )
}
