'use client'

import { createContext, useContext } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { sectionTabsFor } from '@/lib/nav/tenant-nav'
import type { MemberRole } from '@/lib/auth/roles'
import { cn } from '@/lib/utils/cn'

type SectionTabsContext = { role: MemberRole; industry: string; enabledModules: string[] }

const Ctx = createContext<SectionTabsContext | null>(null)

/** Gives every page's header what it needs to work out which tabs this member can see. */
export const SectionTabsProvider = Ctx.Provider

/**
 * Tab strip for pages that share one sidebar entry (Menu, Resources, Pricing &
 * Offers, Payroll). Rendered by PageHeader, directly under the page's title and
 * description, so every tabbed page reads title → what it is for → tabs →
 * content. The sidebar stays one level deep while every page stays one click
 * away. On a page that isn't part of a tabbed section it draws just the divider.
 */
export function SectionTabs() {
  const pathname = usePathname()
  const ctx = useContext(Ctx)
  const section = ctx ? sectionTabsFor(pathname, ctx) : null
  if (!section) return <div aria-hidden className="mb-6 border-b border-border" />
  // One tab can be a prefix of its siblings (/dashboard/reports vs /dashboard/reports/pnl):
  // only the longest match is current.
  const current = section.tabs
    .filter((t) => pathname === t.href || pathname.startsWith(t.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0]
  return (
    <nav aria-label={`${section.label} sections`} className="no-print mb-6 border-b border-border">
      <ul className="scrollbar-none -mb-px flex gap-1 overflow-x-auto">
        {section.tabs.map((t) => {
          const active = t.href === current?.href
          return (
            <li key={t.href} className="shrink-0">
              <Link
                href={t.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group relative flex h-11 items-center gap-2 border-b-2 px-3.5 text-sm font-medium transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                  active
                    ? 'border-primary bg-gradient-to-t from-primary/[0.07] to-transparent text-primary'
                    : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
              >
                {t.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
