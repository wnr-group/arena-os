import { AlertTriangle, Info } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

/**
 * A short instruction or heads-up beside the thing it explains ("Guests see
 * this on your booking page", "Changes apply to new bookings only"). Use
 * `tone="warning"` for a limitation the user must not miss. One or two lines —
 * if it needs more, it belongs in the page description.
 */
export function InfoNote({
  children,
  tone = 'info',
  className,
}: {
  children: React.ReactNode
  tone?: 'info' | 'warning'
  className?: string
}) {
  const Icon = tone === 'warning' ? AlertTriangle : Info
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm',
        tone === 'warning'
          ? 'border-[var(--amber-border)] bg-warning-bg text-warning'
          : 'border-border bg-accent/60 text-accent-foreground',
        className,
      )}
    >
      <Icon size={16} aria-hidden className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}
