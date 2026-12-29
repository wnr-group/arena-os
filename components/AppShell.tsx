'use client'

import { useEffect, useState } from 'react'
import { LogOut, Menu, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Sidebar } from '@/components/Sidebar'
import { Breadcrumbs } from '@/components/Breadcrumbs'
import { DocumentTitle } from '@/components/DocumentTitle'
import { SectionTabsProvider } from '@/components/SectionTabs'
import { NavProgress } from '@/components/NavProgress'
import { TopBarActions } from '@/components/TopBarActions'
import { DemoCountdown } from '@/components/demo/DemoCountdown'
import type { MemberRole } from '@/lib/auth/roles'
import { cn } from '@/lib/utils/cn'

const STORAGE_KEY = 'arena-os:sidebar-collapsed'

function initialsOf(name: string) {
  return (
    name
      .split(' ')
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'A'
  )
}

/** The tenant's mark: their uploaded website logo (Settings → Website →
 *  Branding) when there is one, else an initials badge — same size/shape either
 *  way so neither swap reflows the sidebar. */
function TenantMark({ tenantName, logoUrl }: { tenantName: string; logoUrl: string | null }) {
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt={tenantName} className="size-8 shrink-0 rounded-lg object-cover" />
    )
  }
  return (
    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
      {initialsOf(tenantName)}
    </div>
  )
}

/** Dashboard shell: sidebar nav, top bar and content frame shared across every authenticated tenant page. */
export function AppShell({
  industryLabel,
  industry,
  enabledModules,
  tenantName,
  logoUrl,
  role,
  userFullName,
  userEmail,
  roleLabel,
  signOutAction,
  walkinsEnabled,
  branchId,
  demoRemainingMs = null,
  children,
}: {
  industryLabel: string
  industry: string
  /** Plan modules the workspace is granted, for hiding nav entries it cannot open. */
  enabledModules: string[]
  tenantName: string
  /** The tenant's website logo, straight off the draft. Null falls back to the initials badge. */
  logoUrl: string | null
  role: MemberRole
  userFullName: string | null
  userEmail: string
  roleLabel: string
  signOutAction: () => void | Promise<void>
  /** Gates the global time's-up alarm in the top bar — non-restaurant + canManageWalkins. */
  walkinsEnabled: boolean
  /** The tenant's primary branch, for the alarm poll. Null when walkinsEnabled
   *  is false or no primary branch is configured yet. */
  branchId: string | null
  /** Set while the workspace is inside its free demo: the server-measured time left, in ms. */
  demoRemainingMs?: number | null
  children: React.ReactNode
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const displayName = userFullName?.trim() || userEmail

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === '1') setCollapsed(true)
    } catch {
      // Storage unavailable (private browsing) — the sidebar just starts expanded.
    }
  }, [])

  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  function toggle() {
    setCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
      } catch {
        // Preference just won't persist.
      }
      return next
    })
  }

  /** Signed-in member + sign out, pinned to the bottom of both the desktop sidebar and the drawer. */
  function profileFooter(compact: boolean) {
    return (
      <div className={cn('border-t border-border p-3', compact && 'flex flex-col items-center gap-2')}>
        <div className={cn('flex items-center gap-2.5', compact && 'justify-center')}>
          <div
            title={compact ? `${displayName} · ${roleLabel}` : undefined}
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
          >
            {initialsOf(displayName)}
          </div>
          {!compact && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-foreground">{displayName}</p>
              <p className="truncate text-[11px] text-muted-foreground">{roleLabel}</p>
            </div>
          )}
          <form action={signOutAction} className={cn(compact && 'hidden')}>
            <button
              type="submit"
              title="Sign out"
              aria-label="Sign out"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <LogOut size={16} />
            </button>
          </form>
        </div>
        {compact && (
          <form action={signOutAction}>
            <button
              type="submit"
              title="Sign out"
              aria-label="Sign out"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <LogOut size={16} />
            </button>
          </form>
        )}
      </div>
    )
  }

  /** Brand row + tenant identity — the same header in the sidebar and the drawer. */
  function brandHeader(compact: boolean) {
    return (
      <>
        <div className={cn('flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-4', compact && 'justify-center px-0')}>
          <TenantMark tenantName={tenantName} logoUrl={logoUrl} />
          {!compact && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight text-primary">{tenantName}</p>
              <p className="truncate text-[11px] text-muted-foreground">{industryLabel}</p>
            </div>
          )}
        </div>
      </>
    )
  }

  return (
    <div className="dashboard-shell fixed inset-0 flex overflow-hidden bg-background text-foreground transition-colors duration-200">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'no-print relative hidden h-full min-h-0 shrink-0 flex-col border-r border-border bg-accent transition-[width] duration-200 ease-out lg:flex',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        {brandHeader(collapsed)}
        <Sidebar role={role} industry={industry} enabledModules={enabledModules} collapsed={collapsed} />
        {profileFooter(collapsed)}

        <button
          type="button"
          onClick={toggle}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className="absolute -right-3 top-[2.65rem] z-20 flex size-6 items-center justify-center rounded-md border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
      </aside>

      {/* Mobile / tablet drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="relative flex h-full w-72 max-w-[85vw] flex-col border-r border-border-strong bg-accent shadow-2xl animate-in slide-in-from-left"
          >
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-2 top-1.5 z-10 flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X size={18} />
            </button>
            {brandHeader(false)}
            <Sidebar
              role={role}
              industry={industry}
              enabledModules={enabledModules}
              collapsed={false}
              onNavigate={() => setMobileOpen(false)}
            />
            {profileFooter(false)}
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <NavProgress />
        <header className="no-print flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3 sm:px-5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="-ml-1 flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[rgba(139,34,66,0.07)] hover:text-primary lg:hidden"
            aria-label="Open menu"
            aria-expanded={mobileOpen}
          >
            <Menu size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <Breadcrumbs />
            <DocumentTitle tenantName={tenantName} />
          </div>
          {demoRemainingMs !== null && <DemoCountdown initialRemainingMs={demoRemainingMs} />}
          <TopBarActions walkinsEnabled={walkinsEnabled} branchId={branchId} />
        </header>

        <main id="app-main-scroll" className="min-w-0 flex-1 overflow-y-auto bg-background/50">
          <SectionTabsProvider value={{ role, industry, enabledModules }}>
            {/* One width cap for every page, as store-forge does: pages fill it rather than each choosing a narrower max-w. */}
            <div className="mx-auto w-full max-w-screen-2xl">{children}</div>
          </SectionTabsProvider>
        </main>
      </div>
    </div>
  )
}
