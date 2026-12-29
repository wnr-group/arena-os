'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LayoutDashboard, LogOut, Menu, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { ArenaLogo } from '@/components/ui/ArenaLogo'
import { ArenaWordmark } from './ui/ArenaWordmark'
import type { MarketingViewer } from './viewer'
import { BookDemoButton } from './BookDemo'
import { signOutToHome } from '@/lib/actions/auth'

// Absolute `/#id` hrefs so the same bar works from /signup as well as the homepage.
const NAV_LINKS = [
  { href: '/#features', label: 'Features' },
  { href: '/#industries', label: 'Industries' },
  { href: '/#pricing', label: 'Pricing' },
  { href: '/#faq', label: 'FAQ' },
  { href: '/about', label: 'About' },
  { href: '/contact', label: 'Contact' },
]

/** Sticky top nav for the platform's root marketing pages. Transparent at the top of the page, frosted glass once
 * scrolled. Signed out: a Sign in link. Signed in: a profile menu (name, email, sign out) instead — there is deliberately no
 * link to /admin here; platform admins open it by address. Links collapse behind a hamburger below `md`. */
export function MarketingNavbar({ viewer = null }: { viewer?: MarketingViewer } = {}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header
      className={cn(
        'sticky top-0 z-50 transition-all duration-300',
        scrolled || open
          ? 'border-b border-border bg-background/80 shadow-sm backdrop-blur-xl'
          : 'border-b border-transparent bg-transparent',
      )}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="group flex min-w-0 items-center gap-2.5" onClick={() => setOpen(false)}>
          <ArenaLogo className="h-9 w-auto shrink-0" />
          <ArenaWordmark />
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href ? 'page' : undefined}
              className={cn(
                'rounded-lg px-3.5 py-2 text-sm font-medium transition hover:bg-accent hover:text-foreground',
                pathname === link.href ? 'bg-accent text-foreground' : 'text-muted-foreground',
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <BookDemoButton className="hidden items-center justify-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm shadow-primary/25 transition hover:bg-primary-hover sm:inline-flex">
            Book a Demo
          </BookDemoButton>
          {!viewer && (
            <Link
              href="/login"
              className="hidden rounded-lg px-4 py-2 text-sm font-semibold transition hover:bg-accent sm:inline-flex"
            >
              Sign in
            </Link>
          )}
          {viewer && <ProfileMenu viewer={viewer} />}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg transition hover:bg-accent md:hidden"
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-border px-4 pb-4 pt-2 md:hidden" aria-label="Mobile">
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                aria-current={pathname === link.href ? 'page' : undefined}
                className={cn(
                  'rounded-lg px-3 py-3 text-sm font-medium transition hover:bg-accent hover:text-foreground',
                  pathname === link.href ? 'bg-accent text-foreground' : 'text-muted-foreground',
                )}
              >
                {link.label}
              </Link>
            ))}
            {!viewer && (
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-3 text-sm font-semibold transition hover:bg-accent"
              >
                Sign in
              </Link>
            )}
            {viewer && (
              <div className="mt-2 border-t border-border pt-3">
                <div className="flex items-center gap-3 px-3 pb-2">
                  <Avatar viewer={viewer} />
                  <ProfileName viewer={viewer} />
                </div>
                {/* A plain <a>, not <Link>: /onboarding/continue mints a one-time token, which a prefetch must never do. */}
                <a href="/onboarding/continue" className="flex w-full items-center gap-2 rounded-lg px-3 py-3 text-left text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground">
                  <LayoutDashboard size={16} aria-hidden /> Open my workspace
                </a>
                <form action={signOutToHome}>
                  <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-3 py-3 text-left text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground">
                    <LogOut size={16} aria-hidden /> Sign out
                  </button>
                </form>
              </div>
            )}
          </div>
        </nav>
      )}
    </header>
  )
}

function initials(viewer: NonNullable<MarketingViewer>): string {
  const source = viewer.name?.trim() || viewer.email
  const parts = source.split(/[\s@.]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[1][0] : '')).toUpperCase()
}

function Avatar({ viewer }: { viewer: NonNullable<MarketingViewer> }) {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
      {initials(viewer)}
    </span>
  )
}

function ProfileName({ viewer }: { viewer: NonNullable<MarketingViewer> }) {
  return (
    <span className="min-w-0 text-left leading-tight">
      <span className="block truncate text-sm font-semibold text-foreground">{viewer.name?.trim() || viewer.email}</span>
      {viewer.name?.trim() && <span className="block truncate text-xs text-muted-foreground">{viewer.email}</span>}
    </span>
  )
}

/** Avatar button + dropdown for a signed-in visitor. Closes on outside click and Escape. */
function ProfileMenu({ viewer }: { viewer: NonNullable<MarketingViewer> }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative hidden md:block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${viewer.name?.trim() || viewer.email}`}
        className="flex items-center gap-2 rounded-full border border-border-strong bg-card py-1 pl-1 pr-3 transition hover:bg-accent"
      >
        <Avatar viewer={viewer} />
        <span className="max-w-[9rem] truncate text-sm font-semibold">{viewer.name?.trim().split(/\s+/)[0] || viewer.email}</span>
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-64 overflow-hidden rounded-2xl border border-border-strong bg-card p-2 shadow-xl shadow-black/10">
          <div className="flex items-center gap-3 px-3 py-3">
            <Avatar viewer={viewer} />
            <ProfileName viewer={viewer} />
          </div>
          <div className="my-1 h-px bg-border" />
          <a href="/onboarding/continue" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground">
            <LayoutDashboard size={16} aria-hidden /> Open my workspace
          </a>
          <form action={signOutToHome}>
            <button type="submit" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground">
              <LogOut size={16} aria-hidden /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
