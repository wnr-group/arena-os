import { AuthShell } from '@/components/auth/AuthShell'
import { BusinessDetailsForm } from '@/components/onboarding/BusinessDetailsForm'
import { SignedInAs } from '@/components/onboarding/SignedInAs'
import { onboardingGate } from '@/lib/onboarding/gate'
import { readBusinessDraft } from '@/lib/onboarding/service'
import { rootDomain } from '@/lib/tenant/subdomain'

export const metadata = { title: 'Your business — Arena OS' }

/**
 * Step 2 of onboarding. Reached directly by anyone signed in with no business details (Scenario A), and again
 * from the review step's "Edit". Pre-filled from whatever has already been saved.
 */
export default async function BusinessStepPage() {
  const { user } = await onboardingGate('/onboarding/business', ['business', 'workspace'])
  const draft = await readBusinessDraft(user.id)

  return (
    <AuthShell variant="signup" topRight={<SignedInAs email={user.email} />}>
      <BusinessDetailsForm draft={draft} domain={rootDomain()} />
    </AuthShell>
  )
}
