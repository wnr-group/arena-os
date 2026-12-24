'use client'

import { useEffect, useState } from 'react'
import { Settings2, X } from 'lucide-react'

/**
 * A gear button that opens a side panel holding a page's own settings, so a
 * manager can configure the page they are looking at without leaving it. The
 * content is a server-rendered slot (`children`); the drawer only owns open/close.
 */
export function SettingsDrawer({
  title,
  description,
  label = 'Settings',
  children,
}: {
  title: string
  description?: string
  label?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
      >
        <Settings2 size={15} /> {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l bg-background shadow-xl">
            <header className="flex items-start justify-between gap-3 border-b px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold">{title}</h2>
                {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close settings" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted">
                <X size={18} />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto px-5 pb-8">{children}</div>
          </aside>
        </div>
      )}
    </>
  )
}
