import Link from 'next/link'
import { cn } from '@/lib/utils/cn'
import { formatMoney } from '@/lib/format'

/**
 * A plan's summary card — name, one-line pitch and price, with a footer slot —
 * used in the admin plans list. (The public pricing page is the comparison table,
 * components/marketing/sections/PlanComparisonTable.tsx.) Presentational only: it
 * decides nothing about access.
 */
const whole = (n: number, currency: string) => formatMoney(Math.round(n), currency).replace(/\.00$/, '')

export function PlanPricingCard({
  name,
  description,
  monthlyPrice,
  annualPrice,
  currency = 'INR',
  billing = 'monthly',
  popular = false,
  badge = 'Most Popular',
  clampDescription = false,
  footer,
  className,
  cardRef,
}: {
  name: string
  description?: string | null
  monthlyPrice: string | number
  annualPrice: string | number
  currency?: string
  billing?: 'monthly' | 'annual'
  popular?: boolean
  badge?: string
  /** Cut the description to two lines. */
  clampDescription?: boolean
  footer?: React.ReactNode
  className?: string
  cardRef?: string
}) {
  const monthly = Number(monthlyPrice) || 0
  const yearly = Number(annualPrice) || 0
  const shown = billing === 'annual' && yearly > 0 ? yearly / 12 : monthly

  return (
    <div
      data-plan-card={cardRef}
      className={cn(
        'relative flex h-full flex-col rounded-2xl p-6 transition-all duration-200',
        popular
          ? 'border border-[#6a2240] bg-gradient-to-b from-[#561a33] to-[#35101f] text-white shadow-xl shadow-primary/20'
          : 'border border-border-strong bg-card text-foreground shadow-sm hover:border-primary/40',
        className,
      )}
    >
      <div className="mb-2 flex min-h-[24px] items-center justify-between gap-2">
        <h3 className="text-lg font-extrabold tracking-tight">{name.trim() || 'Untitled plan'}</h3>
        {popular && (
          <span className="inline-flex shrink-0 items-center rounded-full bg-[#e3b565] px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider text-[#34122a]">
            {badge}
          </span>
        )}
      </div>
      <p
        className={cn(
          'min-h-[34px] text-xs leading-relaxed',
          clampDescription && 'line-clamp-2',
          popular ? 'text-white/75' : 'text-muted-foreground',
        )}
      >
        {description?.trim() || ' '}
      </p>

      <div className={cn('mt-4 border-b pb-5', popular ? 'border-white/15' : 'border-border-strong')}>
        <div className="flex items-baseline gap-1">
          <span className="text-3xl font-extrabold tracking-tight tabular-nums">{whole(shown, currency)}</span>
          <span className={cn('text-xs font-semibold', popular ? 'text-white/75' : 'text-muted-foreground')}>/mo</span>
        </div>
        <p className={cn('mt-1 h-4 text-[11px] font-medium', popular ? 'text-[#e3b565]' : 'text-muted-foreground')}>
          {billing === 'annual'
            ? yearly > 0
              ? `Billed ${whole(yearly, currency)} yearly`
              : ''
            : yearly > 0
              ? `${whole(yearly / 12, currency)}/mo billed annually`
              : ''}
        </p>
      </div>

      <div className="flex-1" />

      {footer && <div className="mt-5">{footer}</div>}
    </div>
  )
}

/**
 * The plan card's action button ("Start 14-Day Free Trial", "Book a 15-Min
 * Demo"). A site path uses next/link; any other link is a plain anchor. With no
 * `href` it renders a non-interactive look-alike, for the admin preview.
 */
export function PlanCardButton({
  label,
  href,
  popular = false,
}: {
  label: string
  href?: string
  popular?: boolean
}) {
  const cls = cn(
    'flex w-full cursor-pointer items-center justify-center rounded-xl border py-2.5 text-xs transition',
    popular
      ? 'border-[#d4b05a] bg-gradient-to-b from-[#d9b867] to-[#c9a24c] font-extrabold text-[#34122a] hover:from-[#e3c576] hover:to-[#d4b05a]'
      : 'border-primary/25 bg-muted font-bold text-primary hover:border-primary hover:bg-primary hover:text-white',
  )
  if (!href) return <span className={cls}>{label}</span>
  return href.startsWith('/') ? (
    <Link href={href} className={cls}>
      {label}
    </Link>
  ) : (
    <a href={href} className={cls} rel="noopener">
      {label}
    </a>
  )
}
