import { cn } from '@/lib/utils/cn'

/**
 * The one page introduction every tenant dashboard page opens with: a title,
 * a plain-language line saying what the page is for, and the page's primary
 * actions. Keep `description` to one or two sentences about THIS page — what
 * the user can do here and what happens next — not generic filler.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('page-enter mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5', className)}>
      <div className="flex min-w-0 items-stretch gap-3.5">
        <span aria-hidden className="w-1 shrink-0 rounded-full bg-gradient-to-b from-primary to-primary/20" />
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.65rem]">{title}</h1>
          {description ? <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}
