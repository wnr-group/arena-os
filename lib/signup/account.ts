import 'server-only'
import { eq } from 'drizzle-orm'
import { ownerDb } from '@/db'
import { users } from '@/db/schema'
import { hashPassword } from '@/lib/auth/password'
import { createSession } from '@/lib/auth/session'
import { pgError } from '@/lib/utils/errors'

/**
 * Create a plain ACCOUNT — a person, not a business — and sign them in on this host.
 *
 * Shared by the two flows that start from "just an account": "Book a demo" (registerAccount) and workspace
 * onboarding (registerOnboardingAccount). Only the `users` row is written; no workspace, branch or plan.
 *
 * Signing in here is right because the account is created on the ROOT domain, where both flows continue,
 * so the host-only session cookie is exactly the scope needed.
 */
export class AccountExistsError extends Error {
  constructor() {
    super('An account with this email already exists. Sign in instead.')
    this.name = 'AccountExistsError'
  }
}

export async function createAccountAndSignIn(input: {
  fullName: string
  email: string
  /** E.164, or null when the flow does not collect one. */
  phone: string | null
  password: string
}): Promise<{ userId: string }> {
  const [taken] = await ownerDb.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1)
  if (taken) throw new AccountExistsError()

  try {
    const [user] = await ownerDb
      .insert(users)
      .values({
        email: input.email,
        passwordHash: await hashPassword(input.password),
        fullName: input.fullName,
        phone: input.phone,
      })
      .returning({ id: users.id })
    await createSession(user.id)
    return { userId: user.id }
  } catch (e) {
    // Two sign-ups racing for one email: the unique index decides, and it is a field error, not a 500.
    if (pgError(e).code === '23505') throw new AccountExistsError()
    throw e
  }
}
