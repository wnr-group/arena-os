'use client'

import { useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Loader2, X } from 'lucide-react'
import { DEMO_STATUSES, STATUS_LABEL } from '@/lib/demo/constants'
import { SearchInput } from '@/components/platform/ui/SearchInput'

const FIELD =
  'h-9 rounded-lg border bg-card px-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

/** Status + created-date filters for the demo bookings table. Search is the shared SearchInput; everything lives in the URL. */
export function DemoFilters() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, startTransition] = useTransition()

  function set(key: string, value: string) {
    const next = new URLSearchParams(params.toString())
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    const qs = next.toString()
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
  }

  const status = params.get('status') ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const active = !!(status || from || to || params.get('q'))

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <SearchInput placeholder="Search name, email, phone or reference" />

      <label className="text-xs font-medium text-muted-foreground">
        Status
        <select value={status} onChange={(e) => set('status', e.target.value)} className={`${FIELD} mt-1 block`}>
          <option value="">All statuses</option>
          {DEMO_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>

      <label className="text-xs font-medium text-muted-foreground">
        Requested from
        <input type="date" value={from} max={to || undefined} onChange={(e) => set('from', e.target.value)} className={`${FIELD} mt-1 block`} />
      </label>
      <label className="text-xs font-medium text-muted-foreground">
        to
        <input type="date" value={to} min={from || undefined} onChange={(e) => set('to', e.target.value)} className={`${FIELD} mt-1 block`} />
      </label>

      {active && (
        <button
          type="button"
          onClick={() => startTransition(() => router.replace(pathname, { scroll: false }))}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          {pending ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <X size={14} aria-hidden />}
          Clear
        </button>
      )}
    </div>
  )
}
