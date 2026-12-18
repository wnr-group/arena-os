import { cn } from '@/lib/utils/cn'

/** A single shimmering block. Uses the app-wide .skeleton-shimmer (globals.css). */
export function Skel({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton-shimmer rounded-md', className)} />
}

/** Wraps a loading screen so assistive tech hears one "loading", not 40 blocks. */
export function LoadingShell({ children, label = 'Loading' }: { children: React.ReactNode; label?: string }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}…</span>
      {children}
    </div>
  )
}

export function SkeletonHeader({ actions = 0, description = true }: { actions?: number; description?: boolean }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-2.5">
        <Skel className="h-7 w-56" />
        {description && <Skel className="h-4 w-80 max-w-full" />}
      </div>
      {actions > 0 && (
        <div className="flex gap-2">
          {Array.from({ length: actions }).map((_, i) => (
            <Skel key={i} className="h-9 w-32 rounded-lg" />
          ))}
        </div>
      )}
    </div>
  )
}

export function SkeletonStats({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border bg-card p-5">
          <div className="flex items-start justify-between">
            <Skel className="h-4 w-24" />
            <Skel className="size-9 rounded-xl" />
          </div>
          <Skel className="mt-4 h-8 w-20" />
          <Skel className="mt-3 h-3 w-32" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonCard({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-2xl border bg-card', className)}>
      <div className="flex items-center justify-between border-b px-5 py-3.5">
        <Skel className="h-4 w-36" />
        <Skel className="h-8 w-24 rounded-lg" />
      </div>
      {children}
    </div>
  )
}

export function SkeletonTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <SkeletonCard>
      <div className="border-b bg-muted/60 px-5 py-3">
        <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((_, i) => (
            <Skel key={i} className="h-3 w-16" />
          ))}
        </div>
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="border-b px-5 py-4 last:border-0">
          <div className="grid items-center gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((_, c) => (
              <Skel key={c} className={cn('h-4', c === 0 ? 'w-40' : 'w-20')} />
            ))}
          </div>
        </div>
      ))}
    </SkeletonCard>
  )
}

export function SkeletonForm({ fields = 4 }: { fields?: number }) {
  return (
    <SkeletonCard className="mb-6">
      <div className="space-y-5 p-5">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skel className="h-3 w-28" />
            <Skel className="h-10 w-full rounded-lg" />
          </div>
        ))}
        <Skel className="h-9 w-28 rounded-lg" />
      </div>
    </SkeletonCard>
  )
}

export function SkeletonChart() {
  return (
    <SkeletonCard className="mb-6">
      <div className="flex h-56 items-end gap-3 p-5">
        {[40, 65, 50, 80, 60, 90, 70, 55, 85, 75].map((h, i) => (
          <div key={i} className="flex flex-1 items-end self-stretch">
            <div aria-hidden className="skeleton-shimmer w-full rounded-t-md" style={{ height: `${h}%` }} />
          </div>
        ))}
      </div>
    </SkeletonCard>
  )
}
