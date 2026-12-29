'use client'

import { ArrowLeft, ArrowRight, Gamepad2, Loader2, Sparkles } from 'lucide-react'

/** Shared chrome for a wizard step's content (M21 #3) — no border/shadow, so
 *  it reads as part of the page rather than a boxed-in card. */
export function WizardCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="wizard-step-in py-2">
      {children}
    </div>
  )
}

/** Back / Continue (or submit) footer, sticky to the bottom of a step card. */
export function WizardFooter({
  onBack,
  backLabel = 'Back',
  onNext,
  nextLabel,
  nextDisabled,
  pending,
}: {
  onBack?: () => void
  backLabel?: string
  onNext: () => void
  nextLabel: string
  nextDisabled?: boolean
  pending?: boolean
}) {
  return (
    <div className="mt-8 flex items-center justify-between gap-3">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          disabled={pending}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-card px-4 text-sm font-medium text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ArrowLeft size={15} /> {backLabel}
        </button>
      ) : (
        <span />
      )}
      <button
        type="button"
        onClick={onNext}
        disabled={nextDisabled || pending}
        className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? <Loader2 size={15} className="animate-spin" /> : null}
        {nextLabel}
        {!pending && <ArrowRight size={15} />}
      </button>
    </div>
  )
}

/** A large selectable tile — the premium replacement for a plain <button> or
 *  <select> option, used for station/resource-type/mode pickers. */
export function SelectableTile({
  selected,
  onClick,
  icon,
  title,
  subtitle,
  badge,
  disabled,
}: {
  selected: boolean
  onClick: () => void
  icon?: React.ReactNode
  title: string
  subtitle?: string
  badge?: React.ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        selected
          ? 'border-primary bg-accent/40 ring-1 ring-primary'
          : 'border-border bg-card hover:border-border-strong hover:bg-muted/60'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      {icon && (
        <span
          className={`flex size-9 items-center justify-center rounded-md border transition-colors ${
            selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-muted text-muted-foreground'
          }`}
        >
          {icon}
        </span>
      )}
      <span className="text-sm font-semibold text-foreground">{title}</span>
      {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
      {badge && <span className="mt-0.5">{badge}</span>}
      {selected && (
        <span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <svg viewBox="0 0 20 20" fill="currentColor" className="size-3">
            <path
              fillRule="evenodd"
              d="M16.704 5.29a1 1 0 010 1.415l-7.5 7.5a1 1 0 01-1.415 0l-3.5-3.5a1 1 0 111.415-1.414L8.5 12.086l6.79-6.796a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      )}
    </button>
  )
}

/** Placeholder for a SelectableTile while its options are still loading —
 *  same border/padding/icon-slot shape so the grid doesn't reflow once the
 *  real tiles arrive. */
export function SelectableTileSkeleton() {
  return (
    <div className="animate-pulse rounded-lg border border-border bg-card p-4">
      <div className="size-9 rounded-md bg-muted" />
      <div className="mt-3 h-3.5 w-3/4 rounded bg-muted" />
      <div className="mt-2 h-3 w-1/2 rounded bg-muted" />
    </div>
  )
}

/** Numbered sub-step header — breaks a stack of pickers (device type, set,
 *  setup, …) into a clearly sequential set of decisions instead of one
 *  undifferentiated wall of tiles. */
export function WizardStepHeader({
  step,
  icon,
  title,
  subtitle,
}: {
  step: number
  icon: React.ReactNode
  title: string
  subtitle?: string
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border-strong bg-muted text-xs font-semibold tabular-nums text-foreground">
        {step}
      </span>
      <div className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-semibold leading-6 text-foreground">
          {icon}
          {title}
        </span>
        {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  )
}

/** Panel wrapper for one sub-step's picker — a faint tinted card so each
 *  decision reads as its own block rather than blending into the next. */
export function WizardStepPanel({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-5">
      {children}
    </div>
  )
}

/** A row of pill chips — used for duration and time-offset pickers instead
 *  of a native <select>. */
export function ChipRow({
  options,
  value,
  onChange,
}: {
  options: { value: number; label: string }[]
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`h-9 rounded-md border px-3.5 text-sm font-medium tabular-nums transition-colors ${
            value === o.value
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border-strong bg-card text-foreground hover:bg-muted'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const wizardInput =
  'w-full rounded-lg border border-border-strong bg-background px-3 py-2 text-base outline-none transition placeholder:text-muted-foreground/70 focus:border-primary focus:ring-2 focus:ring-ring sm:text-sm'
export const wizardLabel = 'text-[13px] font-medium text-foreground'
export const wizardHint = 'mt-1 text-xs text-muted-foreground'
export const wizardError = 'mt-1 text-sm text-destructive'

/**
 * M24 #4 UI polish — a setup option gets its own richer treatment instead of
 * reusing the plain device/set SelectableTile: the price is the headline
 * (this is the whole point of a setup), a "Setup" tag marks it as a named
 * upgrade, and "No setup" reads as the deliberately plainer default rather
 * than just another tile in the row.
 */
export function SetupOptionTile({
  selected,
  onClick,
  title,
  price,
  unit,
  isBaseRate,
}: {
  selected: boolean
  onClick: () => void
  title: string
  price: string
  unit: string
  isBaseRate?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex flex-col gap-3 rounded-lg border p-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        selected
          ? 'border-primary bg-accent/40 ring-1 ring-primary'
          : isBaseRate
            ? 'border-dashed border-border-strong bg-muted/20 hover:bg-muted/60'
            : 'border-border bg-card hover:border-border-strong hover:bg-muted/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`flex size-8 items-center justify-center rounded-lg transition-colors ${
            selected
              ? 'bg-primary text-primary-foreground'
              : isBaseRate
                ? 'bg-muted text-muted-foreground'
                : 'bg-accent text-accent-foreground'
          }`}
        >
          {isBaseRate ? <Gamepad2 size={15} /> : <Sparkles size={15} />}
        </span>
        {!isBaseRate && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
            Setup
          </span>
        )}
      </div>
      <div>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="mt-1 flex items-baseline gap-1">
          <span className="text-lg font-bold tabular-nums text-primary">{price}</span>
          <span className="text-xs font-medium text-muted-foreground">/ {unit}</span>
        </p>
      </div>
      {selected && (
        <span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <svg viewBox="0 0 20 20" fill="currentColor" className="size-3">
            <path
              fillRule="evenodd"
              d="M16.704 5.29a1 1 0 010 1.415l-7.5 7.5a1 1 0 01-1.415 0l-3.5-3.5a1 1 0 111.415-1.414L8.5 12.086l6.79-6.796a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      )}
    </button>
  )
}
