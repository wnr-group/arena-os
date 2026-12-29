'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PAGE_SIZE_OPTIONS } from '@/lib/pagination'

type Props = {
  page: number
  pageSize: number
  total: number
  /** Names the list for screen readers: "Bookings pages". */
  label: string
  /** Rows-per-page choices. The bar hides when the total fits the smallest one. */
  pageSizes?: number[]
  className?: string
  /** Anchor to land on after a page change, e.g. 'ledger', so a long page doesn't jump to the top. */
  hash?: string
} & (
  | {
      /**
       * Server mode: page and size live in the URL, so a page is a real, shareable link.
       * Plain data (not a function) so a server component can pass it to this client one.
       */
      basePath: string
      /** Other search params to keep on every link, e.g. { range: 'week' }. */
      query?: Record<string, string>
      /** The size the page falls back to; it is left out of the URL. */
      defaultPageSize: number
      onPageChange?: never
      onPageSizeChange?: never
    }
  | {
      /** Client mode: the caller already holds every row and slices it itself. */
      basePath?: never
      query?: never
      defaultPageSize?: never
      onPageChange: (page: number) => void
      onPageSizeChange: (pageSize: number) => void
    }
)

/** Page numbers to show: first, last and the current page ±1, with `null` as an ellipsis. */
function pageWindow(page: number, pageCount: number): (number | null)[] {
  const keep = new Set([1, pageCount, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pageCount))
  const sorted = [...keep].sort((a, b) => a - b)
  const out: (number | null)[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(null)
    out.push(p)
  })
  return out
}

const BTN =
  'inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border px-2 text-xs font-medium tabular-nums transition-colors'
const BTN_IDLE = 'border-border-strong bg-card text-foreground hover:bg-muted'
const BTN_ACTIVE = 'border-primary bg-primary text-primary-foreground'
const BTN_OFF = 'pointer-events-none border-border text-muted-foreground/50'

/**
 * Pagination footer shared by the bookings tables. Same look in both modes:
 * "Showing a–b of n", a rows-per-page select and numbered page buttons. Server
 * mode renders links (the URL carries ?page= and ?size=); client mode renders
 * buttons that call back into the caller's own state.
 */
export function PaginationBar({ page, pageSize, total, label, pageSizes = PAGE_SIZE_OPTIONS, className = '', hash, ...mode }: Props) {
  const router = useRouter()
  if (total <= Math.min(...pageSizes)) return null

  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(page, pageCount)
  const from = (current - 1) * pageSize + 1
  const to = Math.min(current * pageSize, total)
  const sizes = pageSizes.includes(pageSize) ? pageSizes : [...pageSizes, pageSize].sort((a, b) => a - b)

  const serverMode = mode.basePath !== undefined
  function hrefFor(target: number, size: number) {
    const base = mode.basePath ?? ''
    const params = new URLSearchParams(mode.query)
    if (size !== mode.defaultPageSize) params.set('size', String(size))
    if (target > 1) params.set('page', String(target))
    const qs = params.toString()
    const url = qs ? `${base}?${qs}` : base
    return hash ? `${url}#${hash}` : url
  }

  function changeSize(next: number) {
    if (serverMode) router.push(hrefFor(1, next))
    else mode.onPageSizeChange?.(next)
  }

  function step(target: number, content: React.ReactNode, ariaLabel: string, disabled: boolean, isActive = false) {
    const cls = `${BTN} ${disabled ? BTN_OFF : isActive ? BTN_ACTIVE : BTN_IDLE}`
    if (disabled || isActive) {
      return (
        <span aria-label={ariaLabel} aria-current={isActive ? 'page' : undefined} aria-disabled={disabled || undefined} className={cls}>
          {content}
        </span>
      )
    }
    return serverMode ? (
      <Link href={hrefFor(target, pageSize)} aria-label={ariaLabel} className={cls}>
        {content}
      </Link>
    ) : (
      <button type="button" aria-label={ariaLabel} onClick={() => mode.onPageChange?.(target)} className={cls}>
        {content}
      </button>
    )
  }

  return (
    <nav aria-label={`${label} pages`} className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-xs tabular-nums text-muted-foreground">
          Showing {from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
        </p>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Rows per page
          <select
            value={pageSize}
            onChange={(e) => changeSize(Number(e.target.value))}
            className="h-8 rounded-md border border-border-strong bg-card px-2 text-xs font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring"
          >
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1">
        {step(current - 1, <ChevronLeft size={14} aria-hidden />, 'Previous page', current <= 1)}
        {pageWindow(current, pageCount).map((p, i) =>
          p === null ? (
            <span key={`gap-${i}`} aria-hidden className="px-1 text-xs text-muted-foreground">
              …
            </span>
          ) : (
            <span key={p}>{step(p, p, `Page ${p}`, false, p === current)}</span>
          ),
        )}
        {step(current + 1, <ChevronRight size={14} aria-hidden />, 'Next page', current >= pageCount)}
      </div>
    </nav>
  )
}
