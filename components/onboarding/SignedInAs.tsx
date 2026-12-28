'use client'

import { signOutToHome } from '@/lib/actions/auth'

/** Top-right of the onboarding frame: who is signed in, and a way out (progress is saved, so signing back in resumes). */
export function SignedInAs({ email }: { email: string }) {
  return (
    <>
      <span className="hidden sm:inline">{email} · </span>
      <button type="button" onClick={() => void signOutToHome()} className="font-semibold text-foreground hover:underline">
        Sign out
      </button>
    </>
  )
}
