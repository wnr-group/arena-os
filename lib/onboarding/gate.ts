import 'server-only'
import { notFound, redirect } from 'next/navigation'
import { getCurrentUser, type CurrentUser } from '@/lib/auth/session'
import { currentTenantSlug } from '@/lib/tenant/context'
import { resolveOnboardingFor } from './service'
import { pathForDestination, type OnboardingDestination } from './state'

/**
 * The guard every onboarding page runs first: root domain only, signed in, and — the point of the whole feature —
 * on the step the database says they belong on. Anyone who reaches a step by typed URL, Back button or a stale tab
 * is redirected to where they actually are (a person with a workspace goes to it; someone with no business details
 * is sent to the business step), so a step can never be skipped and a saved one is never repeated.
 */
export async function onboardingGate(
  path: string,
  allowed: ReadonlyArray<OnboardingDestination['step']>,
): Promise<{ user: CurrentUser; dest: OnboardingDestination }> {
  // A workspace subdomain has no onboarding.
  if (await currentTenantSlug()) notFound()

  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`)

  const dest = await resolveOnboardingFor(user)
  if (!allowed.includes(dest.step)) redirect(pathForDestination(dest))
  return { user, dest }
}
