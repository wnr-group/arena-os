'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from 'react'
import { AlertCircle, ArrowRight, Check, Loader2, PhoneCall, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { publicSiteFont } from '@/lib/fonts'
import { createDemoBooking } from '@/lib/actions/demo-bookings'
import {
  DEMO_WINDOWS,
  SURVEY_AUTOMATE,
  SURVEY_PROBLEMS,
  SURVEY_SYSTEMS,
  SURVEY_VENUES,
  automateLabel,
  problemLabel,
  venueLabel,
  windowLabel,
  type DemoWindowKey,
} from '@/lib/demo/constants'
import type { DemoViewer } from './viewer'

type DemoApi = { open: (context?: string) => void }
const DemoContext = createContext<DemoApi | null>(null)

/** Opens the demo modal. Returns null outside a `DemoProvider` so callers can simply hide their button. */
export function useBookDemo() {
  return useContext(DemoContext)
}

type Step = 'contact' | 'survey' | 'done'

const FIELD =
  'w-full rounded-xl border border-border-strong bg-muted px-3.5 py-2.5 text-xs text-foreground placeholder:text-subtle-foreground transition focus:border-primary focus:bg-card focus:outline-none sm:text-[13px]'

function chip(active: boolean) {
  return cn(
    'rounded-lg px-2.5 py-1.5 text-[11px] transition',
    active ? 'border-2 border-primary bg-accent font-bold text-accent-foreground' : 'border border-border-strong bg-muted font-semibold hover:border-primary/50',
  )
}

type Option = { key: string; label: string }

/**
 * "Book a 15-min demo" flow: contact details + a preferred call window, then an optional five-question survey.
 *
 * Submitting creates a real, PENDING demo request (createDemoBooking) that the Arena OS team confirms into an
 * actual appointment. The window the visitor picks is when to call them, not a reserved slot. A visitor who is
 * not signed in is sent straight to the sign-up page and returned here (`?demo=1` reopens the form).
 */
export function DemoProvider({ viewer, children }: { viewer: DemoViewer; children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [step, setStep] = useState<Step>('contact')
  const [interest, setInterest] = useState('')

  const [name, setName] = useState(viewer?.name ?? '')
  const [email, setEmail] = useState(viewer?.email ?? '')
  const [phone, setPhone] = useState(viewer?.phone ?? '')
  const [timing, setTiming] = useState<DemoWindowKey>(DEMO_WINDOWS[0].key)

  const [venues, setVenues] = useState<string[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [system, setSystem] = useState<string | null>(null)
  const [automate, setAutomate] = useState<string | null>(null)
  const [scale, setScale] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const [sentSurvey, setSentSurvey] = useState(false)
  const [pending, startTransition] = useTransition()

  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const open = useCallback(
    (ctx?: string) => {
      // Signed out: no popup. Straight to the sign-up page, which brings them back here (?demo=1) once they have an account.
      if (!viewer) {
        window.location.assign('/signup?demo=1')
        return
      }
      setInterest(ctx ?? '')
      setError(null)
      // A finished request starts a fresh one; an unfinished one keeps what was typed.
      setStep((s) => (s === 'done' ? 'contact' : s))
      setIsOpen(true)
    },
    [viewer],
  )
  const close = useCallback(() => setIsOpen(false), [])

  // Back from sign-in / sign-up lands on "?demo=1": reopen the form, then tidy the address bar.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('demo') !== '1') return
    url.searchParams.delete('demo')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    open()
  }, [open])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [isOpen, close])

  useEffect(() => {
    if (isOpen && step === 'contact') nameRef.current?.focus()
  }, [isOpen, step])

  function goToSurvey() {
    if (!formRef.current?.reportValidity()) return
    setError(null)
    setStep('survey')
  }

  function submit(withSurvey: boolean) {
    if (!formRef.current?.reportValidity()) {
      setStep('contact')
      return
    }
    setError(null)
    startTransition(async () => {
      const r = await createDemoBooking({
        fullName: name,
        email,
        phone,
        preferredWindow: timing,
        interest: interest || undefined,
        survey: withSurvey
          ? {
              venueTypes: venues,
              problem: problem ?? undefined,
              currentSystem: system ?? undefined,
              automateFirst: automate ?? undefined,
              scale: scale || undefined,
            }
          : null,
      })
      if (r.needsSignIn) {
        // The session ended while the form was open: sign back in and return to the booking.
        window.location.assign(`/login?next=${encodeURIComponent(`${window.location.pathname}?demo=1`)}`)
        return
      }
      if (r.error || !r.reference) {
        setError(r.error ?? 'Could not send your request. Please try again.')
        return
      }
      setReference(r.reference)
      setSentSurvey(withSurvey && (venues.length > 0 || !!problem || !!system || !!automate || scale.trim() !== ''))
      setStep('done')
    })
  }

  function toggleVenue(key: string) {
    setVenues((v) => (v.includes(key) ? v.filter((k) => k !== key) : [...v, key]))
  }

  const summary = [
    interest,
    ...(sentSurvey ? [venues.map(venueLabel).join(', '), problemLabel(problem), automateLabel(automate)] : ['Survey skipped']),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <DemoContext.Provider value={{ open }}>
      {children}

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pending) close()
          }}
          className={cn('fixed inset-0 z-[60] flex items-center justify-center bg-foreground/70 p-4 backdrop-blur-sm', publicSiteFont.className)}
        >
          <div className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-border-strong bg-card p-6 text-foreground shadow-2xl sm:p-8">
            <button
              type="button"
              onClick={close}
              aria-label="Close booking modal"
              className="absolute right-5 top-5 rounded-xl p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <X size={20} />
            </button>

            {(step === 'contact' || step === 'survey') && (
              <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="space-y-4">
                {/* STEP 1: contact details & timing */}
                <div className={cn('space-y-4', step !== 'contact' && 'hidden')}>
                  <div className="pr-8">
                    <Progress current={1} />
                    <h3 id="demo-title" className="mt-3 text-xl font-extrabold tracking-tight sm:text-2xl">Book Your 15-Min Demo Call</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Enter your contact details and preferred time window to continue.</p>
                  </div>

                  <div>
                    <label htmlFor="demo-name" className="mb-1.5 block text-xs font-bold">
                      Full Name <span className="text-primary">*</span>
                    </label>
                    <input ref={nameRef} id="demo-name" required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Arjun Sharma" className={FIELD} />
                  </div>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="demo-email" className="mb-1.5 block text-xs font-bold">
                        Email Address <span className="text-primary">*</span>
                      </label>
                      <input id="demo-email" type="email" required maxLength={150} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@yourvenue.in" className={FIELD} />
                    </div>
                    <div>
                      <label htmlFor="demo-phone" className="mb-1.5 block text-xs font-bold">
                        Phone / WhatsApp <span className="text-primary">*</span>
                      </label>
                      <input
                        id="demo-phone"
                        type="tel"
                        required
                        maxLength={30}
                        pattern="\+?[0-9\s()\-]{10,30}"
                        title="Enter a phone number with at least 10 digits, e.g. +91 98765 43210"
                        autoComplete="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className={FIELD}
                      />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-bold">
                      Best Timing to Contact You (IST) <span className="text-primary">*</span>
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Best timing to contact you">
                      {DEMO_WINDOWS.map((w) => (
                        <button
                          key={w.key}
                          type="button"
                          role="radio"
                          aria-checked={w.key === timing}
                          onClick={() => setTiming(w.key)}
                          className={cn('rounded-xl px-2 py-2.5 text-center text-xs transition', w.key === timing ? 'border-2 border-primary bg-accent font-bold text-accent-foreground' : 'border border-border-strong bg-muted font-semibold hover:border-primary/50')}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">We&apos;ll try to reach you in this window. Your exact demo time is confirmed by our team.</p>
                  </div>

                  {error && step === 'contact' && <ErrorNote>{error}</ErrorNote>}

                  <div className="space-y-2.5 pt-2">
                    <button
                      type="button"
                      onClick={goToSurvey}
                      disabled={pending}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary-hover disabled:opacity-50 sm:text-sm"
                    >
                      <span>Continue to Quick 5-Question Survey</span>
                      <ArrowRight size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => submit(false)}
                      disabled={pending}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-muted py-2.5 text-xs font-semibold text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {pending && <Loader2 size={14} className="animate-spin" />}
                      Skip Survey &amp; Book Call Directly
                    </button>
                  </div>
                </div>

                {/* STEP 2: five-question survey (every question optional) */}
                <div className={cn('space-y-4', step !== 'survey' && 'hidden')}>
                  <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                    <div>
                      <Progress current={2} />
                      <h3 className="mt-2 text-lg font-extrabold tracking-tight sm:text-xl">Quick Survey – Step 2 of 2</h3>
                      <p className="text-xs text-muted-foreground">Help Us Tailor Your Demo (5 Questions)</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => submit(false)}
                      disabled={pending}
                      className="whitespace-nowrap rounded-lg border border-border-strong bg-accent px-2.5 py-1 text-xs font-bold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Skip Survey →
                    </button>
                  </div>
                  <p className="-mt-1 text-[11px] text-muted-foreground">Every question is optional — answer what you like.</p>

                  <Question title="1. Which type of venue or arena do you run?" hint="Pick all that apply">
                    {SURVEY_VENUES.map((o) => (
                      <button key={o.key} type="button" role="checkbox" aria-checked={venues.includes(o.key)} onClick={() => toggleVenue(o.key)} className={chip(venues.includes(o.key))}>
                        {o.label}
                      </button>
                    ))}
                  </Question>
                  <SingleQuestion title="2. What is the biggest operational problem you face today?" options={SURVEY_PROBLEMS} value={problem} onChange={setProblem} />
                  <SingleQuestion title="3. What system are you currently using?" options={SURVEY_SYSTEMS} value={system} onChange={setSystem} />
                  <SingleQuestion title="4. What do you want Arena OS to automate first?" options={SURVEY_AUTOMATE} value={automate} onChange={setAutomate} />
                  <div>
                    <label htmlFor="demo-note" className="mb-1.5 block text-xs font-bold">
                      5. How many tables / stations / studios do you have, or any specific goal?
                    </label>
                    <textarea
                      id="demo-note"
                      rows={3}
                      maxLength={1000}
                      value={scale}
                      onChange={(e) => setScale(e.target.value)}
                      placeholder="e.g. 12 PS5 bays + café kitchen across 2 branches, or want multi-branch sync"
                      className={cn(FIELD, 'resize-y')}
                    />
                  </div>

                  {error && step === 'survey' && <ErrorNote>{error}</ErrorNote>}

                  <div className="flex flex-col items-center gap-2.5 pt-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setStep('contact')}
                      disabled={pending}
                      className="w-full rounded-xl border border-border-strong bg-muted px-4 py-2.5 text-xs font-bold transition hover:bg-accent disabled:opacity-50 sm:w-auto"
                    >
                      ← Back
                    </button>
                    <button
                      type="button"
                      onClick={() => submit(true)}
                      disabled={pending}
                      className="flex w-full flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                    >
                      {pending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                      <span>Submit Survey &amp; Book Call</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {step === 'done' && (
              <div className="py-3 text-center">
                <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full border border-mint-border bg-success-bg text-success">
                  <Check size={28} />
                </div>
                <h3 id="demo-title" className="text-2xl font-extrabold">Your demo request is in</h3>
                <p role="status" className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  Thank you, <strong className="text-foreground">{name.trim()}</strong>. Our team will try to reach you between{' '}
                  <strong className="text-primary">{windowLabel(timing)}</strong> IST and confirm your exact demo time. Nothing is scheduled until we confirm it.
                </p>
                <div className="mx-auto mt-4 inline-block rounded-xl border border-border-strong bg-accent px-4 py-2">
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Booking reference</span>
                  <span className="font-mono text-lg font-extrabold tracking-wider text-accent-foreground">{reference}</span>
                </div>
                <div className="mt-4 space-y-2.5 rounded-2xl border border-border-strong bg-muted p-4 text-left text-xs">
                  {[
                    ['Status:', 'Pending confirmation'],
                    ['Name:', name.trim()],
                    ['Email:', email.trim()],
                    ['Phone / WhatsApp:', phone.trim()],
                    ['Contact Window:', `${windowLabel(timing)} (IST)`],
                    ...(summary ? [['Details:', summary]] : []),
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3">
                      <span className="text-muted-foreground">{k}</span>
                      <span className="text-right font-bold">{v}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row">
                  <a href={`/demo/${reference}`} className="w-full rounded-xl border border-border-strong bg-accent py-2.5 text-center text-xs font-bold text-accent-foreground transition hover:bg-accent/70">
                    View booking details
                  </a>
                  <button type="button" onClick={close} className="w-full rounded-xl bg-primary py-2.5 text-xs font-bold text-primary-foreground shadow transition hover:bg-primary-hover">
                    Done →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </DemoContext.Provider>
  )
}

function Progress({ current }: { current: 1 | 2 }) {
  return (
    <div role="group" aria-label={`Step ${current} of 2`}>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-accent px-3 py-1 text-[10.5px] font-bold uppercase tracking-widest text-accent-foreground">
        <PhoneCall size={12} className="text-primary" />
        15-Min Live Call · Step {current} of 2
      </span>
      <div className="mt-2.5 flex gap-1.5" aria-hidden>
        <span className="h-1 flex-1 rounded-full bg-primary" />
        <span className={cn('h-1 flex-1 rounded-full', current === 2 ? 'bg-primary' : 'bg-border-strong')} />
      </div>
    </div>
  )
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
      <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}

function Question({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-xs font-bold">
        {title} {hint && <span className="font-normal text-muted-foreground">({hint})</span>}
      </span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

/** One answer at most; tapping the chosen option again clears it, since every question is optional. */
function SingleQuestion({ title, options, value, onChange }: { title: string; options: Option[]; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div>
      <span className="mb-1.5 block text-xs font-bold">{title}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={value === o.key} onClick={() => onChange(value === o.key ? null : o.key)} className={chip(value === o.key)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A button that opens the demo modal; renders nothing where no `DemoProvider` is mounted (e.g. a page without one). */
export function BookDemoButton({ className, context, children }: { className?: string; context?: string; children: React.ReactNode }) {
  const demo = useBookDemo()
  if (!demo) return null
  return (
    <button type="button" onClick={() => demo.open(context)} className={className}>
      {children}
    </button>
  )
}
