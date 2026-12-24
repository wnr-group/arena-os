import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

/**
 * What to show instead of a blank table or list. Say why it's empty and what to
 * do next; pass `action` (a button or link) when there is a clear first step.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'page-enter flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-gradient-to-b from-accent/40 to-card/60 px-6 py-14 text-center',
        className,
      )}
    >
      <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent text-primary ring-8 ring-accent/40">
        <Icon size={20} aria-hidden />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}
