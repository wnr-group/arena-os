'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { ArenaLogo } from '@/components/ui/ArenaLogo'
import { ArenaWordmark } from '@/components/marketing/ui/ArenaWordmark'
import { cn } from '@/lib/utils/cn'
import { publicSiteFont } from '@/lib/fonts'
import { Breadcrumbs } from './Breadcrumbs'
import { PLATFORM_NAV, isActive } from './nav'
import { ThemeToggle } from './ThemeToggle'
import { UserMenu } from './UserMenu'

export const SIDEBAR_COOKIE = 'arena_admin_sidebar'

function Brand({ compact }: { compact?: boolean }) {
  return (
    <Link href="/admin" className="group flex min-w-0 items-center gap-2.5" aria-label="Arena OS platform admin home">
      <ArenaLogo className="h-8 w-auto shrink-0" />
      {!compact && <ArenaWordmark className="[&>span:first-child]:text-[1.2rem]" />}
    </Link>
  )
}

function Nav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Platform admin" className="space-y-5">
      {PLATFORM_NAV.map((group) => (
        <div key={group.label}>
          {collapsed ? (
            <div className="mx-auto mb-2 h-px w-6 bg-border" />
          ) : (
            <p className="mb-1.5 px-3 text-[0.68rem] font-bold uppercase tracking-[0.14em] text-subtle-foreground">
              {group.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item)
              const Icon = item.icon
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      collapsed && 'justify-center px-0',
                      active
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {active && (
                      <span aria-hidden className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />
                    )}
                    <Icon size={18} aria-hidden className={cn('shrink-0', active ? 'text-primary' : 'text-subtle-foreground group-hover:text-foreground')} />
                    {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

/**
 * The platform admin frame: a collapsible sidebar on desktop, a drawer below
 * `lg`, a sticky top bar with breadcrumbs, and a scrolling content area. The
 * sidebar state lives in a cookie (not localStorage) so the server renders the
 * right width on first paint and nothing jumps.
 */
export function PlatformShell({
  email,
  defaultCollapsed,
  signOutAction,
  children,
}: {
  email: string
  defaultCollapsed: boolean
  signOutAction: () => Promise<void>
  children: React.ReactNode
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [drawer, setDrawer] = useState(false)
  const pathname = usePathname()

  // Close the drawer on navigation and on Escape.
  useEffect(() => setDrawer(false), [pathname])
  useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawer])

  function toggle() {
    setCollapsed((c) => {
      document.cookie = `${SIDEBAR_COOKIE}=${c ? '0' : '1'}; path=/; max-age=31536000; samesite=lax`
      return !c
    })
  }

  return (
    <div className={`flex min-h-dvh bg-muted ${publicSiteFont.className}`}>
      <a
        href="#main"
        className="sr-only z-[60] rounded-lg bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card transition-[width] duration-200 ease-out lg:flex',
          collapsed ? 'w-[4.5rem]' : 'w-64',
        )}
      >
        <div className={cn('flex h-14 items-center border-b px-4', collapsed && 'justify-center px-0')}>
          <Brand compact={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <Nav collapsed={collapsed} />
        </div>
        <div className="border-t p-3">
          <UserMenu email={email} compact={collapsed} signOutAction={signOutAction} />
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className="absolute -right-3 top-[2.9rem] z-10 flex size-6 items-center justify-center rounded-md border bg-card text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
        >
          {collapsed ? <PanelLeftOpen size={14} aria-hidden /> : <PanelLeftClose size={14} aria-hidden />}
        </button>
      </aside>

      {/* Mobile drawer */}
      <div className={cn('fixed inset-0 z-50 lg:hidden', drawer ? 'visible' : 'invisible')} aria-hidden={!drawer}>
        <div
          className={cn('absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200', drawer ? 'opacity-100' : 'opacity-0')}
          onClick={() => setDrawer(false)}
        />
        <aside
          className={cn(
            'absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r bg-card shadow-2xl transition-transform duration-200 ease-out',
            drawer ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div className="flex h-14 items-center justify-between border-b px-4">
            <Brand />
            <button
              type="button"
              onClick={() => setDrawer(false)}
              aria-label="Close navigation"
              className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <Nav onNavigate={() => setDrawer(false)} />
          </div>
          <div className="border-t p-3">
            <UserMenu email={email} signOutAction={signOutAction} />
          </div>
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/85 px-3 backdrop-blur supports-[backdrop-filter]:bg-card/70 sm:px-6">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
          >
            <Menu size={19} aria-hidden />
          </button>
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
            <Breadcrumbs />
            <ThemeToggle />
          </div>
        </header>
        <main id="main" className="mx-auto w-full min-w-0 max-w-[84rem] flex-1 overflow-x-clip px-3 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  )
}
