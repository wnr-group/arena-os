import { isValidElement, type ComponentType } from 'react'
import { STAT_TINT_CLASSES, type StatTint } from '@/lib/ui/statTint'
import { cn } from '@/lib/utils/cn'

type IconProp = React.ReactNode | ComponentType<{ size?: number; className?: string }>

/**
 * The one headline-number card for every dashboard and list page: a small
 * label over a large figure, an optional line of explanation, and the page's
 * icon in a tinted tile. Flat card, no hover lift — the colour carries the
 * meaning (rose = totals, mint = healthy/active, amber = needs attention,
 * slate = inactive; see lib/ui/statTint.ts), only on the icon tile.
 */
export function StatCard({
  icon,
  label,
  value,
  hint,
  tint = 'rose',
  className,
}: {
  icon?: IconProp
  label: string
  value: React.ReactNode
  hint?: string
  tint?: StatTint
  className?: string
}) {
  const { card, icon: iconColour } = STAT_TINT_CLASSES[tint]
  const Icon = icon && !isValidElement(icon) && typeof icon !== 'string' && typeof icon !== 'number' ? (icon as ComponentType<{ size?: number; className?: string }>) : null
  return (
    <div className={cn('rounded-xl border border-border bg-card px-4 py-4 shadow-sm', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm text-muted-foreground">{label}</p>
        {icon ? (
          <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg border', card, iconColour)}>
            {Icon ? <Icon size={16} /> : (icon as React.ReactNode)}
          </span>
        ) : null}
      </div>
      <p className="mt-2 truncate text-2xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
      {hint ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  )
}
