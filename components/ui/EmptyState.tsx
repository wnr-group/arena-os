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
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong bg-card/60 px-6 py-12 text-center',
        className,
      )}
    >
      <span className="mb-3 flex size-11 items-center justify-center rounded-xl bg-accent text-primary">
        <Icon size={20} aria-hidden />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}
