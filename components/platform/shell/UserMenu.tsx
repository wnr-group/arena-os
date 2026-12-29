'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronsUpDown, LogOut } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

function initials(email: string): string {
  const name = email.split('@')[0] ?? '?'
  const parts = name.split(/[._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

/** Account chip at the foot of the sidebar; opens upward with the sign-out action. */
export function UserMenu({
  email,
  compact,
  signOutAction,
}: {
  email: string
  compact?: boolean
  signOutAction: () => Promise<void>
}) {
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
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={compact ? email : undefined}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-xl border border-transparent p-2 text-left transition-colors hover:border-border-strong hover:bg-[rgba(139,34,66,0.07)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          compact && 'justify-center',
        )}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-[#c0396b] text-xs font-bold text-primary-foreground shadow-sm">
          {initials(email)}
        </span>
        {!compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold leading-tight">Platform admin</span>
              <span className="block truncate text-xs text-muted-foreground">{email}</span>
            </span>
            <ChevronsUpDown size={15} aria-hidden className="shrink-0 text-subtle-foreground" />
          </>
        )}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-50 mb-2 w-60 overflow-hidden rounded-xl border bg-card p-1.5 shadow-lg shadow-black/10"
        >
          <div className="px-2.5 py-2">
            <p className="text-xs text-muted-foreground">Signed in as</p>
            <p className="truncate text-sm font-medium">{email}</p>
          </div>
          <div className="my-1 h-px bg-border" />
          <form action={signOutAction}>
            <button
              role="menuitem"
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted"
            >
              <LogOut size={15} aria-hidden /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
