import { Lock } from 'lucide-react'
import { ROLE_LABELS, isOwner, type MemberRole } from '@/lib/auth/roles'
import { rootDomain } from '@/lib/tenant/subdomain'

/**
 * Shown INSTEAD of the dashboard once a workspace's free demo has run out and nothing has paid for it.
 * Full lock — there is no read-only mode. Nothing is deleted: the owner's data is exactly as they left it and
 * returns the moment a plan is paid for.
 *
 * "Choose a plan" is a plain anchor on purpose: the billing portal must load with a fresh layout, and a soft
 * navigation would leave this (locked) layout in place around it.
 */
export function DemoExpiredScreen({
  tenantName,
  role,
  userEmail,
  signOutAction,
}: {
  tenantName: string
  role: MemberRole
  userEmail: string
  signOutAction: () => void | Promise<void>
}) {
  const owner = isOwner(role)
  const protocol = process.env.NODE_ENV === 'production' ? 'https' : 'http'

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 py-12 text-foreground">
      <div className="w-full max-w-md text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent text-primary">
          <Lock size={26} aria-hidden />
        </span>
        <h1 className="mt-6 text-2xl font-extrabold tracking-tight">Your free demo has ended</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The 10-minute tour of <span className="font-semibold text-foreground">{tenantName}</span> is over.
          {owner
            ? ' Purchase a subscription plan to unlock the workspace — everything you set up and every sample record is exactly where you left it.'
            : ' Ask the workspace owner to purchase a subscription plan to unlock it — nothing has been deleted.'}
        </p>

        {owner ? (
          <div className="mt-7 space-y-3">
            <a
              href="/dashboard/settings/billing"
              className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/25"
            >
              Choose a plan
            </a>
            <a
              href={`${protocol}://${rootDomain()}/#pricing`}
              className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-border-strong bg-card px-5 text-sm font-semibold transition hover:bg-muted"
            >
              Compare plans & pricing
            </a>
          </div>
        ) : (
          <p className="mt-6 rounded-xl border border-border-strong bg-muted/50 p-3.5 text-sm text-muted-foreground">
            You&apos;re signed in as {userEmail} ({ROLE_LABELS[role]}). Only the owner can purchase a plan.
          </p>
        )}

        <form action={signOutAction} className="mt-6">
          <button type="submit" className="text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            Sign out
          </button>
        </form>
      </div>
    </main>
  )
}
