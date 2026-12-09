'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LinkPending } from '@/components/LinkPending'
import { cn } from '@/lib/utils/cn'
import type { MemberRole } from '@/lib/auth/roles'
import { resolveActiveItem, visibleNavGroups } from '@/lib/nav/tenant-nav'

type Tip = { label: string; top: number; left: number }

/**
 * The dashboard's left navigation: section headings over a flat list of links.
 * What each member sees comes from lib/nav/tenant-nav.ts — the one nav
 * definition — filtered by role, industry and plan. One level deep, always.
 *
 * Collapsed (icons only) rows show their name in a tooltip. It is positioned
 * with `fixed` from the row's rect because the nav scrolls (`overflow-y-auto`),
 * which would clip an absolutely-positioned tooltip.
 */
export function Sidebar({
  role,
  industry,
  enabledModules,
  collapsed,
  onNavigate,
}: {
  role: MemberRole
  industry: string
  /** Plan modules the workspace is granted — gates entries carrying `module`. */
  enabledModules: string[]
  collapsed?: boolean
  /** Called after a link is chosen — the mobile drawer closes itself with it. */
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const groups = useMemo(
    () => visibleNavGroups({ role, industry, enabledModules }),
    [role, industry, enabledModules],
  )
  const active = useMemo(() => resolveActiveItem(pathname, groups.flatMap((g) => g.items)), [pathname, groups])
  const [tip, setTip] = useState<Tip | null>(null)

  function showTip(label: string, el: HTMLElement) {
    if (!collapsed) return
    const r = el.getBoundingClientRect()
    setTip({ label, top: r.top + r.height / 2, left: r.right + 8 })
  }

  return (
    <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3">
      {groups.map((group, gi) => (
        <div key={group.id} className="flex flex-col gap-0.5">
          {group.id === 'dashboard' ? null : collapsed ? (
            <div aria-hidden className={cn('mx-2 border-t border-border', gi > 0 ? 'my-2' : 'mb-2')} />
          ) : (
            <p className="px-3 pb-1 pt-4 text-xs font-medium text-muted-foreground">
              {group.label}
            </p>
          )}
          {group.items.map((item) => {
            const Icon = item.icon
            const isActive = item === active
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => {
                  setTip(null)
                  onNavigate?.()
                }}
                onMouseEnter={(e) => showTip(item.label, e.currentTarget)}
                onMouseLeave={() => setTip(null)}
                onFocus={(e) => showTip(item.label, e.currentTarget)}
                onBlur={() => setTip(null)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={collapsed ? item.label : undefined}
                className={cn(
                  'flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-[#6b4a52] hover:bg-[rgba(139,34,66,0.07)] hover:text-primary',
                  collapsed && 'justify-center px-0',
                )}
              >
                <Icon size={18} className="shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{item.label}</span>}
                {!collapsed && <LinkPending />}
              </Link>
            )
          })}
        </div>
      ))}
      {collapsed && tip && (
        <span
          role="tooltip"
          style={{ top: tip.top, left: tip.left }}
          className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-lg"
        >
          {tip.label}
        </span>
      )}
    </nav>
  )
}
