import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

/** Server-rendered prev/next footer for platform tables; the page number lives in `?page=`. */
export function Pagination({
  basePath,
  page,
  pageSize,
  total,
  query,
}: {
  basePath: string
  page: number
  pageSize: number
  total: number
  /** Extra search params (e.g. a search term) preserved across page links. */
  query?: Record<string, string>
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  if (pageCount <= 1) return null

  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  const href = (p: number) => {
    const params = new URLSearchParams(query)
    if (p > 1) params.set('page', String(p))
    const qs = params.toString()
    return qs ? `${basePath}?${qs}` : basePath
  }
  const btn =
    'inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors'

  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
      <p className="text-xs text-muted-foreground tabular-nums">
        Showing {from}–{to} of {total.toLocaleString('en-IN')}
      </p>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={cn(btn, 'hover:border-primary/40 hover:bg-accent hover:text-accent-foreground')}>
            <ChevronLeft size={13} aria-hidden /> Previous
          </Link>
        ) : (
          <span className={cn(btn, 'pointer-events-none opacity-40')} aria-disabled>
            <ChevronLeft size={13} aria-hidden /> Previous
          </span>
        )}
        <span className="px-1 text-xs text-muted-foreground tabular-nums">
          Page {page} of {pageCount}
        </span>
        {page < pageCount ? (
          <Link href={href(page + 1)} className={cn(btn, 'hover:border-primary/40 hover:bg-accent hover:text-accent-foreground')}>
            Next <ChevronRight size={13} aria-hidden />
          </Link>
        ) : (
          <span className={cn(btn, 'pointer-events-none opacity-40')} aria-disabled>
            Next <ChevronRight size={13} aria-hidden />
          </span>
        )}
      </div>
    </nav>
  )
}
