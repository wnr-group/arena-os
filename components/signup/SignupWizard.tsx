'use client'

import { useEffect, useState, useTransition } from 'react'
import { ArrowLeft, ArrowRight, Check, Clapperboard, Gamepad2, Glasses, Loader2, Mail, Mic2, Sparkles, User, UtensilsCrossed } from 'lucide-react'
import { checkSlugAvailability, registerAccount, submitSignup } from '@/lib/actions/signup'
import { normalizeSlug, slugProblem, slugProblemMessage, suggestSlug } from '@/lib/platform/slug'
import { cn } from '@/lib/utils/cn'
import { Field, PasswordField, PhoneField, StepBar, TextField, primaryButton, secondaryButton } from '@/components/auth/fields'

/**
 * Sign-up: two short steps.
 *
 *   1. the owner's account — name, email, mobile, password
 *   2. the business — name, type and the workspace address
 *
 * There is no plan step. The workspace is created without a plan and the owner picks one inside it
 * (Settings → Subscription). The one exception is a visitor who clicked a plan on the pricing cards:
 * `initialPlan` carries that choice through, and they start that plan's free trial.
 *
 * ── Nothing here is a security control ──────────────────────────────────────
 * Every check in this file gives a person a fast answer. submitSignup re-validates all of it (field
 * shapes, slug rules, plan existence and activity), and the database has the last word on whether a
 * slug or an email is free. Deleting these checks would change the experience, not the guarantees.
 */

const INDUSTRIES = [
  { value: 'gaming_cafe', label: 'Gaming cafe', icon: Gamepad2 },
  { value: 'recording_studio', label: 'Recording studio', icon: Mic2 },
  { value: 'podcast_studio', label: 'Podcast studio', icon: Clapperboard },
  { value: 'dance_studio', label: 'Dance studio', icon: Sparkles },
  { value: 'vr_centre', label: 'VR centre', icon: Glasses },
  { value: 'restaurant', label: 'Restaurant', icon: UtensilsCrossed },
  { value: 'other', label: 'Something else', icon: Sparkles },
] as const
type Industry = (typeof INDUSTRIES)[number]['value']

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MOBILE = /^[6-9]\d{9}$/

type Account = { name: string; email: string; phone: string; password: string; confirm: string }

function accountErrors(a: Account): Partial<Record<keyof Account, string>> {
  const e: Partial<Record<keyof Account, string>> = {}
  if (a.name.trim().length < 2) e.name = 'Enter your full name.'
  if (!EMAIL.test(a.email.trim())) e.email = 'Enter a valid email address.'
  if (!MOBILE.test(a.phone)) e.phone = 'Enter a 10-digit mobile number starting with 6–9.'
  if (a.password.length < 8) e.password = 'Use at least 8 characters.'
  if (a.confirm !== a.password) e.confirm = 'The two passwords do not match.'
  return e
}

export function SignupWizard({
  domain,
  initialPlan,
  demoFlow = false,
}: {
  domain: string
  /** Set when the visitor chose a plan on the pricing cards. Otherwise the plan is chosen later, in the workspace. */
  initialPlan?: { id: string; name: string } | null
  /** Arrived from "Book a demo": offer the way back to the booking once the account exists. */
  demoFlow?: boolean
}) {
  const [step, setStep] = useState<1 | 2>(1)
  const [account, setAccount] = useState<Account>({ name: '', email: '', phone: '', password: '', confirm: '' })
  const [showAccountErrors, setShowAccountErrors] = useState(false)
  const [serverFieldError, setServerFieldError] = useState<{ email?: string }>({})

  const [companyName, setCompanyName] = useState('')
  const [industry, setIndustry] = useState<Industry>('gaming_cafe')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [availability, setAvailability] = useState<'idle' | 'checking' | 'free' | 'taken' | 'error'>('idle')
  const [availabilityError, setAvailabilityError] = useState<string | null>(null)
  const [showBusinessErrors, setShowBusinessErrors] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ loginUrl: string; planWarning?: string } | null>(null)
  const [pending, start] = useTransition()

  const set = (k: keyof Account) => (v: string) => {
    setAccount((a) => ({ ...a, [k]: v }))
    if (k === 'email') setServerFieldError({})
  }
  const aErr = accountErrors(account)
  const show = showAccountErrors

  // The address follows the business name until the person edits it themselves.
  useEffect(() => {
    if (!slugTouched) setSlug(suggestSlug(companyName))
  }, [companyName, slugTouched])

  const localSlugProblem = slug ? slugProblem(slug) : null

  // Debounced availability — only for a slug that already passes the shape rules.
  useEffect(() => {
    if (!slug || localSlugProblem) {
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
  }, [slug, localSlugProblem])

  const businessOk = companyName.trim().length > 0 && !!slug && !localSlugProblem && availability !== 'taken'

  function next() {
    setShowAccountErrors(true)
    if (Object.keys(aErr).length > 0) return
    setError(null)
    setStep(2)
  }

  /** "Book a demo" path: only a person's details. No business, no workspace; signs them in and returns them to the form. */
  function submitAccountOnly() {
    setShowAccountErrors(true)
    if (Object.keys(aErr).length > 0) return
    setError(null)
    start(async () => {
      const r = await registerAccount({
        ownerName: account.name,
        ownerEmail: account.email,
        ownerPhone: account.phone,
        ownerPassword: account.password,
        ownerPasswordConfirm: account.confirm,
      })
      if (r.error) {
        setError(r.error)
        if (r.field === 'ownerEmail') setServerFieldError({ email: r.error })
        return
      }
      // A full navigation, so the page is rendered fresh with the new session.
      window.location.assign(r.next ?? '/')
    })
  }

  function submit() {
    setShowBusinessErrors(true)
    if (!businessOk) return
    setError(null)
    start(async () => {
      const r = await submitSignup({
        companyName,
        slug: normalizeSlug(slug),
        industry,
        ownerName: account.name,
        ownerEmail: account.email,
        ownerPhone: account.phone,
        ownerPassword: account.password,
        ownerPasswordConfirm: account.confirm,
        ...(initialPlan ? { planId: initialPlan.id, billingPeriod: 'monthly' as const, intent: 'trial' as const } : {}),
      })
      if (r.error) {
        setError(r.error)
        // Send them back to the step that owns the bad field.
        if (r.field === 'ownerEmail') {
          setServerFieldError({ email: r.error })
          setStep(1)
        }
        return
      }
      setDone({ loginUrl: r.loginUrl!, planWarning: r.planWarning })
    })
  }

  const accountFields = (
    <div className="mt-6 space-y-4">
            <TextField label="Full name" icon={User} autoComplete="name" autoFocus maxLength={120} value={account.name} onChange={(e) => set('name')(e.target.value)} placeholder="Arjun Sharma" error={show ? aErr.name : null} />
            <TextField label="Email" type="email" icon={Mail} autoComplete="email" maxLength={255} value={account.email} onChange={(e) => set('email')(e.target.value)} placeholder="you@yourvenue.in" error={serverFieldError.email ?? (show ? aErr.email : null)} />
            <PhoneField label="Mobile number" value={account.phone} onChange={set('phone')} error={show ? aErr.phone : null} />
            <PasswordField label="Password" meter value={account.password} onChange={set('password')} error={show ? aErr.password : null} />
            <PasswordField label="Type it again" value={account.confirm} onChange={set('confirm')} error={show ? aErr.confirm : null} />
    </div>
  )

  // ── done ──────────────────────────────────────────────────────────────────
  if (done) {
    return (
      <div>
        <div className="flex size-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
          <Check size={28} strokeWidth={3} aria-hidden />
        </div>
        <h1 className="mt-6 text-[1.65rem] font-extrabold leading-tight tracking-tight">Your workspace is ready</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">{companyName}</span> is set up at{' '}
          <span className="font-mono text-sm text-foreground">{slug}.{domain}</span>.
        </p>

        {done.planWarning && (
          <p className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm text-amber-700 dark:text-amber-400">{done.planWarning}</p>
        )}

        <div className="mt-6 space-y-3">
          <a href={done.loginUrl} className={primaryButton}>
            Sign in to your workspace <ArrowRight size={17} aria-hidden />
          </a>
          <p className="text-center text-xs text-muted-foreground">Use {account.email} and the password you just chose.</p>
        </div>

        {!initialPlan && (
          <p className="mt-6 rounded-xl border border-border-strong bg-muted/50 p-4 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">Next:</span> choose your plan from <span className="font-medium text-foreground">Settings → Subscription</span> once you&apos;re in.
          </p>
        )}

      </div>
    )
  }

  if (demoFlow) {
    return (
      <form
        key="demo-account"
        onSubmit={(e) => {
          e.preventDefault()
          submitAccountOnly()
        }}
        noValidate
      >
        <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight">Create your account</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Just your details — then you&apos;ll pick a time for your demo.</p>

        {accountFields}

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="mt-6">
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {pending ? 'Creating account…' : 'Create account & continue'}
            {!pending && <ArrowRight size={16} aria-hidden />}
          </button>
        </div>
      </form>
    )
  }

  return (
    <div>
      <StepBar step={step} total={2} />

      {step === 1 ? (
        // `key`s keep React from reusing one step's <form> and buttons for the other: without them the
        // Back button's DOM node becomes step 1's type="submit" Continue mid-click and the browser
        // submits the form, bouncing straight back to step 2.
        <form
          key="account"
          onSubmit={(e) => {
            e.preventDefault()
            next()
          }}
          noValidate
        >
          <h1 className="mt-3 text-[1.65rem] font-extrabold leading-tight tracking-tight">Create your owner account</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">This is how you&apos;ll sign in. It becomes your primary admin login.</p>

          {accountFields}

          <div className="mt-6">
            <button type="submit" className={primaryButton}>
              Continue <ArrowRight size={17} aria-hidden />
            </button>
          </div>
        </form>
      ) : (
        <form
          key="business"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          noValidate
        >
          <h1 className="mt-3 text-[1.65rem] font-extrabold leading-tight tracking-tight">Tell us about your business</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">We&apos;ll set up your workspace with this. You can change the details later.</p>

          <div className="mt-6 space-y-4">
            <TextField
              label="Business name"
              autoFocus
              maxLength={120}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Neon Arena"
              error={showBusinessErrors && !companyName.trim() ? 'Enter your business name.' : null}
            />

            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">Business type</legend>
              <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Business type">
                {INDUSTRIES.map((i) => {
                  const on = industry === i.value
                  const Icon = i.icon
                  return (
                    <button
                      key={i.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setIndustry(i.value)}
                      className={cn(
                        'flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition',
                        on ? 'border-primary bg-accent text-accent-foreground ring-4 ring-primary/10' : 'border-border-strong bg-card hover:border-primary/40 hover:bg-muted/50',
                      )}
                    >
                      <Icon size={16} className={on ? 'text-primary' : 'text-muted-foreground'} aria-hidden />
                      {i.label}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <Field
              label="Workspace address"
              htmlFor="slug"
              error={localSlugProblem ? slugProblemMessage(localSlugProblem) : availability === 'taken' ? 'That address is already taken — try another.' : null}
              hint={
                <p className="min-h-5 text-xs" aria-live="polite">
                  {!localSlugProblem && availability === 'checking' && <span className="text-muted-foreground">Checking…</span>}
                  {!localSlugProblem && availability === 'free' && <span className="text-emerald-600">{slug}.{domain} is available.</span>}
                  {!localSlugProblem && availability === 'error' && <span className="text-muted-foreground">{availabilityError}</span>}
                  {availability === 'idle' && !slug && <span className="text-muted-foreground">Where you and your customers will find your workspace.</span>}
                </p>
              }
            >
              <div className={cn('flex h-10 items-center rounded-lg border bg-card px-3 transition focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/10', localSlugProblem || availability === 'taken' ? 'border-destructive' : 'border-border-strong')}>
                <input
                  id="slug"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true)
                    setSlug(normalizeSlug(e.target.value))
                  }}
                  maxLength={50}
                  placeholder="neon-arena"
                  className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-subtle-foreground"
                />
                <span className="shrink-0 text-sm text-muted-foreground">.{domain}</span>
              </div>
            </Field>

            {initialPlan ? (
              <p className="rounded-xl border border-border-strong bg-muted/50 p-3.5 text-sm text-muted-foreground">
                Starting a <strong className="text-foreground">14-day free trial</strong> of {initialPlan.name}. Nothing is charged.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">No payment needed now — you&apos;ll choose your plan inside your workspace.</p>
            )}

            {error && (
              <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <div className="mt-6 grid grid-cols-[1fr_1.6fr] gap-3">
            <button type="button" onClick={() => setStep(1)} disabled={pending} className={secondaryButton}>
              <ArrowLeft size={16} aria-hidden /> Back
            </button>
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending && <Loader2 size={17} className="animate-spin" aria-hidden />}
              {pending ? 'Creating…' : 'Create workspace'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
