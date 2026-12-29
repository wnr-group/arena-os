'use server'

import { redirect, RedirectType } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { ownerDb } from '@/db'
import { users } from '@/db/schema'
import { verifyPassword } from '@/lib/auth/password'
import { createSession, destroySession } from '@/lib/auth/session'
import { safeNext } from '@/lib/auth/next'
import { ONBOARDING_PATHS } from '@/lib/onboarding/state'
import { currentTenantSlug } from '@/lib/tenant/context'
import { publicRootUrl } from '@/lib/tenant/subdomain'

const credentials = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export type LoginState = { error?: string }

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = credentials.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  })
  if (!parsed.success) {
    return { error: 'Enter a valid email and password.' }
  }

  const { email, password } = parsed.data

  // Identity lookup uses the OWNER connection (RLS-exempt). Auth is a privileged
  // bootstrap that runs before any tenant context exists.
  const [user] = await ownerDb
    .select({ id: users.id, passwordHash: users.passwordHash, isPlatformAdmin: users.isPlatformAdmin })
    .from(users)
    .where(eq(users.email, email.toLowerCase()))
    .limit(1)

  // Verify even when the user is missing to keep timing roughly uniform.
  const ok = user
    ? await verifyPassword(user.passwordHash, password)
    : await verifyPassword(
        '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$0000000000000000000000000000000000000000000',
        password,
      )

  if (!user || !ok) {
    return { error: 'Invalid email or password.' }
  }

  await createSession(user.id)

  // On a tenant subdomain → the workspace; on the root/admin domain → the
  // platform admin panel (which itself checks the is_platform_admin flag).
  //
  // REPLACE, not push: a pushed redirect leaves /login sitting in the history
  // stack, so Back from the dashboard returns to a sign-in form the visitor
  // has already satisfied. Replacing drops it, and app/login/page.tsx turns
  // away anyone who reaches it some other way.
  //
  // A validated `next` (the "Book a demo" flow sends visitors through here and
  // back) is honoured on the root domain only; a tenant subdomain always lands
  // in its own workspace.
  const slug = await currentTenantSlug()
  const next = slug ? null : safeNext(formData.get('next'))
  // On the root domain only platform admins have anything at /admin; everyone else goes through onboarding's
  // one door: a workspace owner lands on their dashboard (via the cross-subdomain handoff), and someone who has
  // not finished onboarding resumes at the step the database says they are on.
  redirect(next ?? (slug ? '/dashboard' : user.isPlatformAdmin ? '/admin' : ONBOARDING_PATHS.continue), RedirectType.replace)
}

/** Sign out from the public marketing site: back to the home page rather than the staff login. */
export async function signOutToHome(): Promise<void> {
  await destroySession()
  redirect('/?signedout=1')
}

export async function signOut(): Promise<void> {
  await destroySession()
  // On a workspace the landing page (root domain) holds its own host-only session; end that one too, or the landing
  // page keeps showing the visitor as signed in. The root domain sends them back to this workspace's login.
  const slug = await currentTenantSlug()
  if (slug) redirect(`${publicRootUrl('/auth/signout')}?from=${encodeURIComponent(slug)}`)
  redirect('/login?signedout=1')
}
