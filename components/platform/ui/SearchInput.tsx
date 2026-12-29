'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Loader2, Search, X } from 'lucide-react'

/**
 * Live search box for server-rendered platform tables. Debounces typing and swaps the `?q=` param with
 * router.replace inside a transition, so results update in place — no full page reload, input keeps focus.
 */
export function SearchInput({ placeholder = 'Search', delay = 300 }: { placeholder?: string; delay?: number }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const urlValue = searchParams.get('q') ?? ''
  const [value, setValue] = useState(urlValue)
  const [pending, startTransition] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Follow external URL changes (back/forward, Clear).
  useEffect(() => setValue(urlValue), [urlValue])
  useEffect(() => () => clearTimeout(timer.current), [])

  function push(next: string) {
    const params = new URLSearchParams(searchParams.toString())
    const q = next.trim()
    if (q) params.set('q', q)
    else params.delete('q')
    params.delete('page')
    const qs = params.toString()
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
  }

  function onChange(next: string) {
    setValue(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => push(next), delay)
  }

  return (
    <div className="relative max-w-sm flex-1">
      <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            clearTimeout(timer.current)
            push(value)
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full rounded-lg border bg-card py-2 pl-9 pr-9 text-sm outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/20 [&::-webkit-search-cancel-button]:hidden"
      />
      {pending ? (
        <Loader2 size={15} aria-hidden className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : (
        value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              clearTimeout(timer.current)
              setValue('')
              push('')
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X size={14} aria-hidden />
          </button>
        )
      )}
    </div>
  )
}
