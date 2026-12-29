import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/session'
import { ONBOARDING_PATHS } from '@/lib/onboarding/state'
import { currentTenantSlug } from '@/lib/tenant/context'
import { rootDomain } from '@/lib/tenant/subdomain'
import { listPublicPlans } from '@/lib/platform/plans/public'
import { AuthShell } from '@/components/auth/AuthShell'
import { SignupWizard } from '@/components/signup/SignupWizard'

/**
 * Self-serve signup (M16 #6) — a business creating its own Arena OS workspace
 * without a platform admin.
 *
 * ── Why it lives at app/signup rather than in a route group ─────────────────
 *
 * app/(public) is the TENANT public site: its layout resolves a slug from the
 * subdomain and 404s without one. Signup is the opposite — it exists precisely
 * because no tenant exists yet — so it sits beside app/login at the app root,
 * which is the same place the staff login and the marketing homepage already
 * occupy on the root domain.
 *
 * proxy.ts needs no change for this. `needsSession` there is
 * `(slug || pathname.startsWith('/admin')) && …`, so on the root domain — where
 * there is no slug and this is not /admin — the route is public already.
 *
 * ── Root domain only ────────────────────────────────────────────────────────
 *
 * A tenant subdomain 404s this route. `acme.arenaos.app/signup` is a nonsense
 * address (Acme does not sign new businesses up), and leaving it reachable
 * would mean a tenant-branded page creating unrelated workspaces.
 *
 * There is no plan step: a plain signup creates the workspace plan-less and the owner chooses a plan
 * inside it. The catalogue is only read here to resolve a `?plan=` link from a pricing card.
 */
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string; demo?: string }> }) {
  const slug = await currentTenantSlug()
  if (slug) notFound()

  // ?plan=<id> from a pricing card carries that plan through to a free trial. Only a convenience: an
  // unknown or retired id is ignored (the page then behaves as a plain signup), and the action
  // re-validates the plan. A plain signup has no plan at all — the owner picks one inside the workspace.
  const { plan: requestedPlan, demo } = await searchParams

  // Someone already signed in has no business seeing the sign-up form: send them to where onboarding says they
  // belong (the business step, the review step, or straight to their workspace). The "Book a demo" and
  // pricing-card trial entries are left as they were.
  if (!demo && !requestedPlan && (await getCurrentUser())) redirect(ONBOARDING_PATHS.continue)
  const plans = requestedPlan ? await listPublicPlans().catch(() => []) : []
  const chosen = plans.find((p) => p.id === requestedPlan)

  return (
    <AuthShell
      variant="signup"
      topRight={
        <>
          Already have an account?{' '}
          <Link href={demo === '1' ? '/login?next=%2F%3Fdemo%3D1' : '/login'} className="font-semibold text-foreground hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignupWizard domain={rootDomain()} initialPlan={chosen ? { id: chosen.id, name: chosen.name } : null} demoFlow={demo === '1'} />
    </AuthShell>
  )
}
