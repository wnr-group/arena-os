import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { getCurrentUser } from '@/lib/auth/session'
import { getActiveContext } from '@/lib/tenant/context'
import { ROLE_LABELS, canManageWalkins, isOwner } from '@/lib/auth/roles'
import { signOut } from '@/lib/actions/auth'
import { getWebsiteSettings } from '@/lib/website/data'
import { AppShell } from '@/components/AppShell'
import { withUser } from '@/db'
import { branches } from '@/db/schema'
import { getEnabledNavModules } from '@/lib/nav/enabled-modules'
import { DemoExpiredScreen } from '@/components/demo/DemoExpiredScreen'
import { LockedBillingShell } from '@/components/demo/LockedBillingShell'
import { industryLabel } from '@/lib/industries/config'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()
  if (!user) redirect('/login')

  const ctx = await getActiveContext()
  if (!ctx) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">No access to this workspace</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You are signed in as {user.email}, but you are not a member of this
            business. Check the subdomain, or contact the owner for an invite.
          </p>
          <form action={signOut} className="mt-6">
            <button className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted">
              Sign out
            </button>
          </form>
        </div>
      </main>
    )
  }

  const { tenant, role } = ctx

  // A workspace whose free demo has run out and that nothing has paid for is LOCKED (lib/demo/clock.ts): the upgrade
  // screen replaces the whole app — no read-only mode. The one exception is the billing portal, which is how it gets
  // unlocked. The path comes from the proxy (it overwrites any client-sent value), and a missing one fails closed.
  // requireContext() refuses every action and readEntitlements() grants nothing, so this is not the only barrier.
  if (ctx.demo?.kind === 'locked') {
    const pathname = (await headers()).get('x-pathname') ?? ''
    const isBilling = pathname === '/dashboard/settings/billing' || pathname.startsWith('/dashboard/settings/billing/')
    if (!isBilling || !isOwner(role)) {
      return <DemoExpiredScreen tenantName={tenant.name} role={role} userEmail={user.email} signOutAction={signOut} />
    }
    return <LockedBillingShell tenantName={tenant.name}>{children}</LockedBillingShell>
  }

  // Same gate as the Sessions nav entry (Sidebar.tsx) — only fetch the branch
  // the top bar's global alarm needs to poll when there's actually something
  // for it to poll.
  const walkinsEnabled = tenant.industry !== 'restaurant' && canManageWalkins(role)
  const branchId = walkinsEnabled
    ? await withUser(ctx.user.id, async (tx) => {
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(and(eq(branches.tenantId, tenant.id), eq(branches.isPrimary, true)))
          .limit(1)
        return branch?.id ?? null
      })
    : null

  // The website builder's DRAFT logo (Settings → Website → Branding) — the
  // same row the editor's own live preview reads (lib/website/data.ts's
  // getWebsiteSettings). Deliberately the draft, not getPublishedBranding's
  // published-only snapshot: an owner who's just uploaded a logo expects the
  // dashboard to reflect it immediately, not only after a separate Publish
  // click (which governs the PUBLIC site going live, an unrelated concern
  // for this internal sidebar). Null until one's been uploaded at all, which
  // falls back to the initials badge AppShell already draws.
  const websiteSettings = await getWebsiteSettings(ctx)
  const logoUrl = websiteSettings?.logoUrl ?? null

  // Nav entries that need a plan module are hidden when the plan lacks it.
  // Presentation only — each page and action still enforces the entitlement.
  const enabledModules = await getEnabledNavModules(ctx)

  return (
    // Merge note: the responsive AppShell (from main) replaced the inline
    // sidebar/header this file used to render. The `no-print` chrome-hiding that
    // the invoice receipt depends on therefore lives inside AppShell now.
    <AppShell
      industryLabel={industryLabel(tenant.industry)}
      industry={tenant.industry}
      enabledModules={enabledModules}
      tenantName={tenant.name}
      logoUrl={logoUrl}
      role={role}
      userFullName={user.fullName}
      userEmail={user.email}
      roleLabel={ROLE_LABELS[role]}
      signOutAction={signOut}
      walkinsEnabled={walkinsEnabled}
      branchId={branchId}
      demoRemainingMs={ctx.demo?.kind === 'active' ? ctx.demo.remainingMs : null}
    >
      {children}
    </AppShell>
  )
}
