'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { sectionTabsFor } from '@/lib/nav/tenant-nav'
import type { MemberRole } from '@/lib/auth/roles'
import { LinkPending } from '@/components/LinkPending'
import { cn } from '@/lib/utils/cn'

/**
 * Tab strip for pages that share one sidebar entry (Menu, Resources, Pricing &
 * Offers, Payroll). Sits under the top bar, so the sidebar stays one level
 * deep while every page stays one click away.
 */
export function SectionTabs({
  role,
  industry,
  enabledModules,
}: {
  role: MemberRole
  industry: string
  enabledModules: string[]
}) {
  const pathname = usePathname()
  const section = sectionTabsFor(pathname, { role, industry, enabledModules })
  if (!section) return null
  return (
    <nav aria-label={`${section.label} sections`} className="no-print shrink-0 border-b border-border bg-card">
      <ul className="scrollbar-none flex gap-1 overflow-x-auto px-3 sm:px-5">
        {section.tabs.map((t) => {
          const active = pathname === t.href || pathname.startsWith(t.href + '/')
          return (
            <li key={t.href} className="shrink-0">
              <Link
                href={t.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group relative -mb-px flex h-11 items-center gap-2 border-b-2 px-3.5 text-sm font-medium transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                  active
                    ? 'border-primary bg-gradient-to-t from-primary/[0.07] to-transparent text-primary'
                    : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
              >
                {t.label}
                <LinkPending />
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
