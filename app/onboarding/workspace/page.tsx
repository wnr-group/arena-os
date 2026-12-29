import { AuthShell } from '@/components/auth/AuthShell'
import { SignedInAs } from '@/components/onboarding/SignedInAs'
import { WorkspaceReview } from '@/components/onboarding/WorkspaceReview'
import { onboardingGate } from '@/lib/onboarding/gate'
import { readBusinessDraft } from '@/lib/onboarding/service'
import { rootDomain } from '@/lib/tenant/subdomain'

export const metadata = { title: 'Create your workspace — Arena OS' }

/** Step 3 of onboarding — only for someone whose business details are saved and who has no workspace yet (Scenario C). */
export default async function WorkspaceStepPage() {
  const { user } = await onboardingGate('/onboarding/workspace', ['workspace'])
  const d = await readBusinessDraft(user.id)
  // The gate guarantees these exist; the check narrows the types without trusting the cast.
  if (!d.businessName || !d.industry || !d.contactPhone || !d.city || !d.slug) return null

  return (
    <AuthShell variant="signup" topRight={<SignedInAs email={user.email} />}>
      <WorkspaceReview
        businessName={d.businessName}
        industry={d.industry}
        contactPhone={d.contactPhone}
        city={d.city}
        address={d.address}
        slug={d.slug}
        domain={rootDomain()}
      />
    </AuthShell>
  )
}
