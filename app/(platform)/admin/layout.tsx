import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { ShieldAlert } from 'lucide-react'
import { ArenaLogo } from '@/components/ui/ArenaLogo'
import { PlatformShell, SIDEBAR_COOKIE } from '@/components/platform/shell/PlatformShell'
import { getCurrentUser } from '@/lib/auth/session'
import { signOut } from '@/lib/actions/auth'
import { publicSiteFont } from '@/lib/fonts'

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()
  if (!user) redirect('/login')

  if (!user.isPlatformAdmin) {
    return (
      <main className={`flex min-h-dvh items-center justify-center bg-muted px-6 ${publicSiteFont.className}`}>
        <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
          <ArenaLogo className="mx-auto h-10 w-auto" />
          <span className="mx-auto mt-6 flex size-12 items-center justify-center rounded-2xl bg-warning-bg text-warning">
            <ShieldAlert size={22} aria-hidden />
          </span>
          <h1 className="mt-4 text-xl font-extrabold tracking-[-0.02em]">Platform administrators only</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            You are signed in as <span className="font-medium text-foreground">{user.email}</span>, which is not a
            platform admin account.
          </p>
          <form action={signOut} className="mt-6">
            <button className="rounded-lg border bg-card px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted">
              Sign out
            </button>
          </form>
        </div>
      </main>
    )
  }

  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === '1'

  return (
    <PlatformShell email={user.email} defaultCollapsed={collapsed} signOutAction={signOut}>
      {children}
    </PlatformShell>
  )
}
