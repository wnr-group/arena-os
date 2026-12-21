'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Search, X } from 'lucide-react'

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'sent', label: 'Sent' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'failed', label: 'Failed' },
]

const SELECT =
  'h-9 rounded-lg border border-border-strong bg-card px-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-ring'

/**
 * URL-driven filters for the message history: every change rewrites the query
 * string and goes back to page 1, so the server re-renders the list and a
 * filtered view is a shareable link. Nothing is filtered in the browser.
 */
export function MessageFilters({ canSearchPhone }: { canSearchPhone: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  function push(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    next.delete('page')
    const qs = next.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  function onSearch(value: string) {
    setQ(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => push({ q: value.trim() }), 300)
  }

  const status = params.get('status') ?? ''
  const channel = params.get('channel') ?? ''
  const event = params.get('event') ?? ''
  const active = Boolean(q || status || channel || event)

  function clearAll() {
    clearTimeout(timer.current)
    setQ('')
    router.replace(pathname, { scroll: false })
  }

  const placeholder = canSearchPhone ? 'Search booking or phone' : 'Search booking number'

  return (
    <div className="space-y-3 border-b border-border px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className={`${SELECT} w-full pl-9 pr-8`}
          />
          {q && (
            <button
              type="button"
              onClick={() => onSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
        <select aria-label="Channel" value={channel} onChange={(e) => push({ channel: e.target.value })} className={SELECT}>
          <option value="">All channels</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="sms">SMS</option>
        </select>
        <select aria-label="Message type" value={event} onChange={(e) => push({ event: e.target.value })} className={SELECT}>
          <option value="">Confirmed &amp; cancelled</option>
          <option value="confirmed">Confirmed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        {active && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <X size={14} aria-hidden /> Clear
          </button>
        )}
      </div>

      <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => {
          const on = status === t.value
          return (
            <button
              key={t.value || 'all'}
              type="button"
              aria-pressed={on}
              onClick={() => push({ status: t.value })}
              className={`rounded-full border px-3.5 py-1 text-xs font-medium transition ${
                on
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-background text-foreground hover:bg-muted'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
