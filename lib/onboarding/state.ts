/**
 * Where does a signed-in person belong right now? — the ONE answer.
 *
 * Pure: it takes facts already read from the database and returns a destination. Every
 * entry point that has to decide (the signup and login pages, the post-login redirect,
 * /onboarding/continue and the two onboarding steps) calls this instead of re-deriving
 * it, so the three scenarios cannot drift apart:
 *
 *   A  account saved, business details missing   → the business-details step
 *   B  workspace exists                          → straight to that workspace's dashboard
 *   C  business details saved, no workspace yet  → the review-and-create step
 *
 * Progress is DERIVED from what is persisted, never from a client-held step number:
 *
 *   step 1  the account            the `users` row — if you are signed in, it is done
 *   step 2  the business details   onboarding_progress.business_completed_at
 *   step 3  the workspace          onboarding_progress.tenant_id / an active membership
 *
 * so a refresh, a logout/login, another browser or a typed URL all land in the same place,
 * and nothing already saved is ever asked for again.
 */

export type OnboardingFacts = {
  isPlatformAdmin: boolean
  /** Workspaces the user is an ACTIVE member of, in the order they should be preferred. */
  workspaces: Array<{ tenantId: string; slug: string; role: string }>
  progress: {
    /** True once every required business field has been saved. */
    businessComplete: boolean
    /** The workspace onboarding created, if any. */
    tenant: { id: string; slug: string } | null
  } | null
}

export type OnboardingDestination =
  /** Platform operators have no onboarding: their home is the admin panel. */
  | { step: 'admin' }
  | { step: 'business' }
  | { step: 'workspace' }
  | { step: 'dashboard'; tenantId: string; slug: string }

export function resolveOnboarding(f: OnboardingFacts): OnboardingDestination {
  if (f.isPlatformAdmin) return { step: 'admin' }

  // Scenario B. Any active membership means they already have somewhere to be — including a staff member
  // invited to somebody else's venue, who must never be asked to describe a business of their own.
  const ws = f.workspaces[0]
  if (ws) return { step: 'dashboard', tenantId: ws.tenantId, slug: ws.slug }

  // Onboarding already created the workspace (a retry, or access since removed): never offer to create another.
  if (f.progress?.tenant) return { step: 'dashboard', tenantId: f.progress.tenant.id, slug: f.progress.tenant.slug }

  // Scenario C, then A.
  if (f.progress?.businessComplete) return { step: 'workspace' }
  return { step: 'business' }
}

/** Where each non-dashboard step lives. */
export const ONBOARDING_PATHS = {
  business: '/onboarding/business',
  workspace: '/onboarding/workspace',
  /** Resolves, mints a handoff for the workspace and redirects. See app/onboarding/continue/route.ts. */
  continue: '/onboarding/continue',
} as const

/** The root-domain path to send someone to for a destination. A dashboard goes via /continue, which mints the handoff. */
export function pathForDestination(d: OnboardingDestination): string {
  switch (d.step) {
    case 'admin':
      return '/admin'
    case 'business':
      return ONBOARDING_PATHS.business
    case 'workspace':
      return ONBOARDING_PATHS.workspace
    case 'dashboard':
      return ONBOARDING_PATHS.continue
  }
}

/** Prefer workspaces they own, then the oldest — a stable, predictable choice when someone belongs to several. */
export function orderWorkspaces<T extends { role: string; createdAt: Date }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const ao = a.role === 'owner' ? 0 : 1
    const bo = b.role === 'owner' ? 0 : 1
    return ao - bo || a.createdAt.getTime() - b.createdAt.getTime()
  })
}
