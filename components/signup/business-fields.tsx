'use client'

import { useEffect, useState } from 'react'
import { checkSlugAvailability } from '@/lib/actions/signup'
import { INDUSTRY_CONFIG, INDUSTRY_VALUES, type TenantIndustry } from '@/lib/industries/config'
import { normalizeSlug, slugProblem, slugProblemMessage, type SlugProblem } from '@/lib/platform/slug'
import { cn } from '@/lib/utils/cn'
import { Field } from '@/components/auth/fields'

/**
 * The business-type picker and workspace-address field, shared by the all-in-one signup wizard (pricing-card
 * trial path) and the persisted onboarding step (/onboarding/business) so the two cannot drift.
 *
 * Nothing here is a security control — the server actions re-validate everything and the database's UNIQUE
 * index has the last word on an address. These give a person a fast answer.
 */

/** Business-type cards, straight from the industry registry — adding an industry there adds a card here. */
export function IndustryPicker({ value, onChange }: { value: TenantIndustry; onChange: (v: TenantIndustry) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium">Business type</legend>
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Business type">
        {INDUSTRY_VALUES.map((v) => {
          const cfg = INDUSTRY_CONFIG[v]
          const on = value === v
          const Icon = cfg.icon
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(v)}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition',
                on ? 'border-primary bg-accent text-accent-foreground ring-4 ring-primary/10' : 'border-border-strong bg-card hover:border-primary/40 hover:bg-muted/50',
              )}
            >
              <Icon size={16} className={on ? 'text-primary' : 'text-muted-foreground'} aria-hidden />
              {cfg.pickerLabel}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{INDUSTRY_CONFIG[value].description}</p>
    </fieldset>
  )
}

export type Availability = 'idle' | 'checking' | 'free' | 'taken' | 'error'

/** Debounced "is this address free?" for a slug that already passes the shape rules. */
export function useSlugAvailability(slug: string): { availability: Availability; availabilityError: string | null; localProblem: SlugProblem | null } {
  const [availability, setAvailability] = useState<Availability>('idle')
  const [availabilityError, setAvailabilityError] = useState<string | null>(null)
  const localProblem = slug ? slugProblem(slug) : null

  useEffect(() => {
    if (!slug || localProblem) {
      setAvailability('idle')
      return
    }
    let cancelled = false
    setAvailability('checking')
    const t = setTimeout(async () => {
      const r = await checkSlugAvailability({ slug })
      if (cancelled) return
      if (r.error) {
        setAvailability('error')
        setAvailabilityError(r.error)
      } else {
        setAvailability(r.available ? 'free' : 'taken')
        setAvailabilityError(null)
      }
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [slug, localProblem])

  return { availability, availabilityError, localProblem }
}

export function WorkspaceAddressField({
  slug,
  onChange,
  domain,
  availability,
  availabilityError,
  localProblem,
  serverError,
}: {
  slug: string
  /** Called with the normalised value the person typed. */
  onChange: (slug: string) => void
  domain: string
  availability: Availability
  availabilityError: string | null
  localProblem: SlugProblem | null
  serverError?: string | null
}) {
  const error = localProblem ? slugProblemMessage(localProblem) : availability === 'taken' ? 'That address is already taken — try another.' : (serverError ?? null)
  return (
    <Field
      label="Workspace address"
      htmlFor="slug"
      error={error}
      hint={
        <p className="min-h-5 text-xs" aria-live="polite">
          {!localProblem && availability === 'checking' && <span className="text-muted-foreground">Checking…</span>}
          {!localProblem && availability === 'free' && <span className="text-emerald-600">{slug}.{domain} is available.</span>}
          {!localProblem && availability === 'error' && <span className="text-muted-foreground">{availabilityError}</span>}
          {availability === 'idle' && !slug && <span className="text-muted-foreground">Where you and your customers will find your workspace.</span>}
        </p>
      }
    >
      <div className={cn('flex h-10 items-center rounded-lg border bg-card px-3 transition focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/10', error ? 'border-destructive' : 'border-border-strong')}>
        <input
          id="slug"
          value={slug}
          onChange={(e) => onChange(normalizeSlug(e.target.value))}
          maxLength={50}
          placeholder="neon-arena"
          className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-subtle-foreground"
        />
        <span className="shrink-0 text-sm text-muted-foreground">.{domain}</span>
      </div>
    </Field>
  )
}
