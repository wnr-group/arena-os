import Link from 'next/link'
import { Check, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { formatMoney } from '@/lib/format'

/**
 * The plan card: name, one-line pitch, price, "Everything in X, plus", and
 * plain-language bullet points. One component for the admin editor preview, the
 * admin plans list and the public pricing section, so a plan looks the same
 * everywhere it is shown. Presentational only — it decides nothing about access.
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
  inheritsFrom,
  heading,
  bullets,
  emptyText = 'Add card points to describe what this plan includes.',
  badge = 'Most Popular',
  maxBullets,
  clampDescription = false,
  more,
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
  /** Name of the tier below; renders "Everything in X, plus". */
  inheritsFrom?: string | null
  /** Custom heading above the points; overrides the automatic "Everything in X, plus". */
  heading?: string | null
  bullets: string[]
  emptyText?: string
  badge?: string
  /** Show only the first N points; the rest belong in `more` (a "view full details" control). */
  maxBullets?: number
  /** Cut the description to two lines; the full text belongs in `more`. */
  clampDescription?: boolean
  /** Rendered under the points, e.g. the button that opens the full-details dialog. */
  more?: React.ReactNode
  footer?: React.ReactNode
  className?: string
  cardRef?: string
}) {
  const monthly = Number(monthlyPrice) || 0
  const yearly = Number(annualPrice) || 0
  const shown = billing === 'annual' && yearly > 0 ? yearly / 12 : monthly
  const visible = maxBullets ? bullets.slice(0, maxBullets) : bullets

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

      <div className="mt-5 flex-1">
        {(heading?.trim() || inheritsFrom) && (
          <p className={cn('mb-2.5 text-[11px] font-extrabold uppercase tracking-wider', popular ? 'text-[#e3b565]' : 'text-primary')}>
            {heading?.trim() || `Everything in ${inheritsFrom}, plus`}
          </p>
        )}
        {bullets.length === 0 ? (
          <p className={cn('text-xs', popular ? 'text-white/60' : 'text-muted-foreground')}>{emptyText}</p>
        ) : (
          <ul className={cn('space-y-2.5 text-[12px] leading-snug', popular ? 'text-white/95' : 'text-foreground')}>
            {visible.map((b, i) => (
              <li key={`${i}-${b}`} className="flex items-start gap-2">
                {popular ? (
                  <CheckCircle2 size={14} aria-hidden className="mt-0.5 shrink-0 text-[#e3b565]" />
                ) : (
                  <Check size={14} aria-hidden className="mt-0.5 shrink-0 text-primary" />
                )}
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}
        {more && <div className="mt-3">{more}</div>}
      </div>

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
