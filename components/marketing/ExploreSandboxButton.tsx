import { Play } from 'lucide-react'

/**
 * The hero's "Explore Live Sandbox": the real thing, not a mock-up. Signed out it starts signup (account →
 * business → create workspace → a free 10-minute tour of the full product); signed in it goes through the
 * onboarding door, which resumes the right step or opens their existing workspace.
 *
 * A plain <a>, not <Link>: /onboarding/continue can mint a one-time handoff token, which a prefetch must never do.
 */
export function ExploreSandboxButton({ className, signedIn = false }: { className?: string; signedIn?: boolean }) {
  return (
    <a href={signedIn ? '/onboarding/continue' : '/signup'} className={className}>
      <Play size={15} className="shrink-0 fill-current" />
      Explore Live Sandbox
    </a>
  )
}
