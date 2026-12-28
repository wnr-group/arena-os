'use client'

import { useId, useState } from 'react'
import { Check, Eye, EyeOff, Lock } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

/** Shared look for every auth input: tall, rounded, with a soft brand ring on focus. */
const BOX =
  'flex h-10 items-center gap-2 rounded-lg border bg-card px-3 transition focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/10'
const INNER = 'h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle-foreground'

export function Field({
  label,
  error,
  hint,
  htmlFor,
  children,
}: {
  label: string
  error?: string | null
  hint?: React.ReactNode
  htmlFor: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : (
        hint
      )}
    </div>
  )
}

export function TextField({
  label,
  icon: Icon,
  error,
  className,
  ...props
}: {
  label: string
  icon?: React.ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>
  error?: string | null
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId()
  const id = props.id ?? auto
  return (
    <Field label={label} error={error} htmlFor={id}>
      <div className={cn(BOX, error ? 'border-destructive' : 'border-border-strong', className)}>
        {Icon && <Icon size={16} className="shrink-0 text-muted-foreground" aria-hidden />}
        <input id={id} aria-invalid={!!error} className={INNER} {...props} />
      </div>
    </Field>
  )
}

/** "+91" sits inside the box; only the ten digits are typed (and kept). */
export function PhoneField({ label, value, onChange, error, ...props }: { label: string; value: string; onChange: (digits: string) => void; error?: string | null } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const auto = useId()
  const id = props.id ?? auto
  return (
    <Field label={label} error={error} htmlFor={id}>
      <div className={cn(BOX, error ? 'border-destructive' : 'border-border-strong')}>
        <span className="shrink-0 border-r border-border-strong pr-2.5 text-sm font-medium text-muted-foreground">+91</span>
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="98765 43210"
          aria-invalid={!!error}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 10))}
          className={INNER}
          {...props}
        />
      </div>
    </Field>
  )
}

export function PasswordField({
  label,
  value,
  onChange,
  error,
  meter = false,
  autoComplete = 'new-password',
  ...props
}: {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string | null
  /** Show the strength bar and the rule checklist (sign-up only). */
  meter?: boolean
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const auto = useId()
  const id = props.id ?? auto
  const [shown, setShown] = useState(false)
  return (
    <Field label={label} error={error} htmlFor={id} hint={meter ? <PasswordMeter value={value} /> : undefined}>
      <div className={cn(BOX, error ? 'border-destructive' : 'border-border-strong')}>
        <Lock size={16} className="shrink-0 text-muted-foreground" aria-hidden />
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          aria-invalid={!!error}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={INNER}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          className="rounded-md p-1 text-muted-foreground transition hover:text-foreground"
        >
          {shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
        </button>
      </div>
    </Field>
  )
}

/** 0–4. Length does most of the work; a number and mixed case / a symbol raise it. */
export function passwordScore(v: string): number {
  if (!v) return 0
  let s = 0
  if (v.length >= 8) s++
  if (v.length >= 12) s++
  if (/\d/.test(v)) s++
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++
  else if (/[^A-Za-z0-9]/.test(v)) s++
  return v.length < 8 ? Math.min(s, 1) : s
}

const LEVELS = [
  { label: '', bar: 'bg-border-strong', text: 'text-muted-foreground' },
  { label: 'Weak', bar: 'bg-destructive', text: 'text-destructive' },
  { label: 'Fair', bar: 'bg-amber-500', text: 'text-amber-600' },
  { label: 'Good', bar: 'bg-amber-500', text: 'text-amber-600' },
  { label: 'Strong', bar: 'bg-emerald-500', text: 'text-emerald-600' },
]

export function PasswordMeter({ value }: { value: string }) {
  const score = passwordScore(value)
  const level = LEVELS[score]
  const rules = [
    { ok: value.length >= 8, text: 'At least 8 characters' },
    { ok: /\d/.test(value), text: 'A number (makes it stronger)' },
  ]
  return (
    <div className="space-y-2 pt-0.5" aria-live="polite">
      <div className="flex items-center gap-3">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-border-strong" role="presentation">
          <div className={cn('h-full rounded-full transition-all duration-300', level.bar)} style={{ width: `${(score / 4) * 100}%` }} />
        </div>
        <span className={cn('w-12 text-right text-xs font-medium', level.text)}>{level.label}</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {rules.map((r) => (
          <li key={r.text} className={cn('flex items-center gap-1.5 text-xs', r.ok ? 'text-emerald-600' : 'text-muted-foreground')}>
            <span className={cn('flex size-4 items-center justify-center rounded-full border', r.ok ? 'border-emerald-600 bg-emerald-600/10' : 'border-border-strong')}>
              {r.ok && <Check size={10} strokeWidth={3} aria-hidden />}
            </span>
            {r.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Step progress: one segment per step, filled up to and including the current one. */
export function StepBar({ step, total }: { step: number; total: number }) {
  return (
    <div>
      <div className="flex gap-2" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step} aria-label={`Step ${step} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full transition-colors duration-300', i < step ? 'bg-primary' : 'bg-border-strong')} />
        ))}
      </div>
      <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted-foreground">
        Step {step} of {total}
      </p>
    </div>
  )
}

export const primaryButton =
  'inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50'
export const secondaryButton =
  'inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border-strong bg-card px-5 text-sm font-semibold transition hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/15 disabled:opacity-50'
