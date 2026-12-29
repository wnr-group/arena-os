import Link from 'next/link'
import { ArrowLeft, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

/** Page title row: optional back link, title, description, and actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  back,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  back?: { href: string; label: string }
  className?: string
}) {
  return (
    <div className={cn('mb-6', className)}>
      {back && (
        <Link
          href={back.href}
          className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft size={14} aria-hidden /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-[-0.03em]">{title}</h1>
          {description && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}

/** The standard surface: rounded card with an optional title bar. */
export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('overflow-hidden rounded-2xl border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)]', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="truncate text-sm font-bold tracking-tight">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}

type Tone = 'primary' | 'success' | 'warning' | 'neutral'
const TONE_TILE: Record<Tone, string> = {
  primary: 'bg-accent text-primary',
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  neutral: 'bg-neutral-bg text-neutral',
}

/** A headline number with an icon tile. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'primary',
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon: LucideIcon
  tone?: Tone
}) {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-[0_1px_2px_rgb(0_0_0/0.03)] transition-shadow hover:shadow-md hover:shadow-black/5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', TONE_TILE[tone])}>
          <Icon size={17} aria-hidden />
        </span>
      </div>
      <p className="mt-3 text-3xl font-extrabold tabular-nums leading-none tracking-[-0.03em]">{value}</p>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

const BADGE: Record<string, string> = {
  active: 'bg-success-bg text-success',
  enabled: 'bg-success-bg text-success',
  on: 'bg-success-bg text-success',
  trial: 'bg-accent text-accent-foreground',
  low: 'bg-warning-bg text-warning',
  suspended: 'bg-warning-bg text-warning',
  cancelled: 'bg-neutral-bg text-neutral',
  disabled: 'bg-neutral-bg text-neutral',
  off: 'bg-neutral-bg text-neutral',
}

/** A status pill with a leading dot; the label doubles as the colour key. */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const cls = BADGE[status.toLowerCase()] ?? 'bg-neutral-bg text-neutral'
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize', cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label ?? status}
    </span>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-accent text-primary">
        <Icon size={22} aria-hidden />
      </span>
      <p className="mt-4 text-sm font-bold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** Table styling shared by every list so they read as one system. */
export const table = {
  wrap: 'overflow-x-auto',
  root: 'w-full text-sm',
  head: 'border-b bg-muted/60 text-left text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted-foreground',
  th: 'px-5 py-3 font-bold',
  row: 'border-b last:border-0 transition-colors hover:bg-muted/50',
  td: 'px-5 py-3.5',
}
