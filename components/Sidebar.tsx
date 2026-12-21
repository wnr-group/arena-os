'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import type { MemberRole } from '@/lib/auth/roles'
import { resolveActiveItem, visibleNavGroups } from '@/lib/nav/tenant-nav'

type Tip = { label: string; top: number; left: number }

/**
 * The dashboard's left navigation: section headings over a flat list of links.
 * What each member sees comes from lib/nav/tenant-nav.ts — the one nav
 * definition — filtered by role, industry and plan. One level deep, except groups
 * flagged `dropdown` (Booking Management, Employee), which expand in place to show their pages.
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
  // Dropdown groups (Booking Management, Employee): closed by default (Dashboard starts open), opened by the member, and
  // forced open whenever the current page is one of their children.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ dashboard: true })
  useEffect(() => {
    const g = groups.find((x) => x.dropdown && active && x.items.includes(active))
    if (g) setOpenGroups((o) => (o[g.id] ? o : { ...o, [g.id]: true }))
  }, [active, groups])

  function showTip(label: string, el: HTMLElement) {
    // Collapsed rows show only an icon, so always tip; expanded rows tip only when the label is cut off.
    if (!collapsed) {
      const text = el.querySelector<HTMLElement>('[data-nav-label]')
      if (!text || text.scrollWidth <= text.clientWidth) return
    }
    const r = el.getBoundingClientRect()
    setTip({ label, top: r.top + r.height / 2, left: r.right + 8 })
  }

  return (
    <nav
      aria-label="Main"
      className="sidebar-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3"
      // Inline so it applies even before the stylesheet rule does: thumb is a faint tint, track is the sidebar colour.
      style={{ scrollbarWidth: 'thin', scrollbarColor: 'color-mix(in srgb, var(--accent-foreground) 22%, var(--accent)) var(--accent)' }}
    >
      {groups.map((group, gi) => {
        const dropdown = group.dropdown && !collapsed ? group.dropdown : null
        const open = Boolean(openGroups[group.id])
        const hasActive = Boolean(active && group.items.includes(active))
        return (
        <div key={group.id} className={cn('flex flex-col gap-0.5', group.bare && gi > 0 && !collapsed && 'mt-2')}>
          {dropdown ? (
            <button
              type="button"
              onClick={() => setOpenGroups((o) => ({ ...o, [group.id]: !open }))}
              aria-expanded={open}
              aria-controls={`nav-group-${group.id}`}
              className={cn(
                'group mt-2 flex h-11 items-center gap-2.5 rounded-xl border px-2 text-[13px] font-semibold transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                open || hasActive
                  ? 'border-primary/20 bg-[rgba(139,34,66,0.06)] text-primary shadow-sm'
                  : 'border-transparent text-[#6b4a52] hover:bg-[rgba(139,34,66,0.07)] hover:text-primary',
              )}
            >
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-200',
                  open || hasActive
                    ? 'bg-gradient-to-br from-primary to-[#b8325c] text-primary-foreground shadow-md shadow-primary/30'
                    : 'bg-[rgba(139,34,66,0.09)] text-primary',
                )}
              >
                <dropdown.icon size={16} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 whitespace-nowrap text-left">{group.label}</span>
              <ChevronDown size={16} className={cn('shrink-0 transition-transform duration-200', open && 'rotate-180')} aria-hidden />
            </button>
          ) : group.bare ? null : collapsed ? (
            <div aria-hidden className={cn('mx-2 border-t border-border', gi > 0 ? 'my-2' : 'mb-2')} />
          ) : (
            <p className="px-3 pb-1 pt-4 text-xs font-medium text-muted-foreground">
              {group.label}
            </p>
          )}
          {(!dropdown || open) && (
          <div id={`nav-group-${group.id}`} className={cn('flex flex-col gap-0.5', dropdown && 'ml-[22px] mt-1.5 border-l-2 border-primary/15 pl-2.5')}>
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
                {!collapsed && <span data-nav-label className="truncate">{item.label}</span>}
              </Link>
            )
          })}
          </div>
          )}
        </div>
        )
      })}
      {tip && (
        <span
          role="tooltip"
          style={{ top: tip.top, left: tip.left, animation: 'navTipIn 0.16s ease-out both' }}
          className="pointer-events-none fixed z-[60] whitespace-nowrap rounded-lg border border-white/10 bg-gradient-to-br from-[#3a1822] to-[#2a0f17] px-3 py-1.5 text-xs font-medium text-white shadow-xl shadow-black/25"
        >
          <span aria-hidden className="absolute -left-1 top-1/2 size-2 -translate-y-1/2 rotate-45 border-b border-l border-white/10 bg-[#3a1822]" />
          {tip.label}
        </span>
      )}
    </nav>
  )
}
