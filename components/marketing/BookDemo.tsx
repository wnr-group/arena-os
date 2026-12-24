'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, PhoneCall, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { publicSiteFont } from '@/lib/fonts'

const TIMINGS = ['10:00 AM – 12:00 PM', '2:00 PM – 4:00 PM', '6:00 PM – 8:00 PM']

type Question = { id: string; title: string; options: string[] }
const SURVEY: Question[] = [
  {
    id: 'venue',
    title: '1. Which type of venue or arena do you run?',
    options: ['Café', 'Salons', 'Gaming / Arcade', 'Dance / Recording Studio', 'Outdoor / Turfs'],
  },
  {
    id: 'problem',
    title: '2. What is the biggest operational problem you face today?',
    options: ['Double bookings & slot clashes', 'Overtime & billing leaks', 'Disconnected kitchen KOT', 'Chasing UPI advances'],
  },
  {
    id: 'system',
    title: '3. What system are you currently using?',
    options: ['Excel / Paper Register', 'Generic Retail / Food POS', 'Separate Apps + Aggregators', 'Launching New Venue'],
  },
  {
    id: 'automate',
    title: '4. What do you want Arena OS to automate first?',
    options: ['Live Timers & Billing', '0% UPI Booking Website', 'KDS Kitchen & Tab Sync', 'Staff Payroll & Owner P&L'],
  },
]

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

/**
 * "Book a 15-min demo" flow: contact details + a preferred call window, then an optional five-question survey.
 * There is no booking backend, so submitting opens the visitor's email app with the request pre-filled and addressed
 * to MARKETING_CONTACT_EMAIL (the same approach as the Contact form). With no address configured, sending is disabled.
 */
export function DemoProvider({ toEmail, children }: { toEmail: string | null; children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [step, setStep] = useState<Step>('contact')
  const [context, setContext] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [timing, setTiming] = useState(TIMINGS[0])
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(SURVEY.map((q) => [q.id, q.options[0]])))
  const [note, setNote] = useState('')
  const [summary, setSummary] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const open = useCallback((ctx?: string) => {
    setContext(ctx ?? '')
    setStep('contact')
    setIsOpen(true)
  }, [])
  const close = useCallback(() => setIsOpen(false), [])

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
    setStep('survey')
  }

  function finish(withSurvey: boolean) {
    if (!toEmail || !formRef.current?.reportValidity()) return
    const surveySummary = withSurvey ? [answers.venue, answers.problem, answers.automate].join(' · ') : 'Survey skipped (live walkthrough ready)'
    const lines = [`Name: ${name.trim()}`, `Email: ${email.trim()}`, `Phone / WhatsApp: ${phone.trim()}`, `Best time to call (IST): ${timing}`]
    if (context) lines.push(`Interested in: ${context}`)
    if (withSurvey) {
      lines.push('', 'Quick survey:')
      for (const q of SURVEY) lines.push(`- ${q.title.replace(/^\d+\.\s*/, '')} ${answers[q.id]}`)
      if (note.trim()) lines.push(`- Stations / goals: ${note.trim()}`)
    }
    const subject = `Arena OS demo request — ${name.trim()}`
    window.location.href = `mailto:${toEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`
    setSummary(context ? `${context} · ${surveySummary}` : surveySummary)
    setStep('done')
  }

  return (
    <DemoContext.Provider value={{ open }}>
      {children}

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) close()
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

            {step !== 'done' ? (
              <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="space-y-4">
                {/* STEP 1: contact details & timing */}
                <div className={cn('space-y-4', step !== 'contact' && 'hidden')}>
                  <div className="pr-8">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-accent px-3 py-1 text-[10.5px] font-bold uppercase tracking-widest text-accent-foreground">
                      <PhoneCall size={12} className="text-primary" />
                      15-Min Live Call · Step 1 of 2
                    </span>
                    <h3 id="demo-title" className="mt-3 text-xl font-extrabold tracking-tight sm:text-2xl">Book Your 15-Min Demo Call</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Enter your contact details and preferred time window to continue.</p>
                  </div>

                  <div>
                    <label htmlFor="demo-name" className="mb-1.5 block text-xs font-bold">
                      Full Name <span className="text-primary">*</span>
                    </label>
                    <input ref={nameRef} id="demo-name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Arjun Sharma" className={FIELD} />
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
                      <input id="demo-phone" type="tel" required maxLength={30} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className={FIELD} />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-bold">
                      Best Timing to Contact You (IST) <span className="text-primary">*</span>
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Best timing to contact you">
                      {TIMINGS.map((t) => (
                        <button
                          key={t}
                          type="button"
                          role="radio"
                          aria-checked={t === timing}
                          onClick={() => setTiming(t)}
                          className={cn('rounded-xl px-2 py-2.5 text-center text-xs transition', t === timing ? 'border-2 border-primary bg-accent font-bold text-accent-foreground' : 'border border-border-strong bg-muted font-semibold hover:border-primary/50')}
                        >
                          {t.replace(' – ', ' to ').replace(':00', '')}
                        </button>
                      ))}
                    </div>
                  </div>

                  {!toEmail && (
                    <p className="rounded-xl border border-border-strong bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">
                      Demo booking isn&apos;t switched on yet — no email address has been configured for this site.
                    </p>
                  )}

                  <div className="space-y-2.5 pt-2">
                    <button
                      type="button"
                      onClick={goToSurvey}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary-hover sm:text-sm"
                    >
                      <span>Continue to Quick 5-Question Survey</span>
                      <ArrowRight size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => finish(false)}
                      disabled={!toEmail}
                      className="w-full rounded-xl border border-border-strong bg-muted py-2.5 text-xs font-semibold text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Skip Survey &amp; Book Call Directly
                    </button>
                  </div>
                </div>

                {/* STEP 2: five-question survey (skippable) */}
                <div className={cn('space-y-4', step !== 'survey' && 'hidden')}>
                  <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                    <div>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-accent px-3 py-1 text-[10.5px] font-bold uppercase tracking-widest text-accent-foreground">
                        Quick Survey · Step 2 of 2
                      </span>
                      <h3 className="mt-2 text-lg font-extrabold tracking-tight sm:text-xl">Help Us Tailor Your Demo (5 Questions)</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => finish(false)}
                      disabled={!toEmail}
                      className="whitespace-nowrap rounded-lg border border-border-strong bg-accent px-2.5 py-1 text-xs font-bold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Skip Survey →
                    </button>
                  </div>

                  {SURVEY.map((q) => (
                    <div key={q.id}>
                      <span className="mb-1.5 block text-xs font-bold">{q.title}</span>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={q.title}>
                        {q.options.map((o) => (
                          <button key={o} type="button" role="radio" aria-checked={answers[q.id] === o} onClick={() => setAnswers((a) => ({ ...a, [q.id]: o }))} className={chip(answers[q.id] === o)}>
                            {o}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div>
                    <label htmlFor="demo-note" className="mb-1.5 block text-xs font-bold">
                      5. How many tables / stations / studios do you have, or any specific goal?
                    </label>
                    <input id="demo-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 12 PS5 bays + café kitchen, or want multi-branch sync" className={FIELD} />
                  </div>

                  <div className="flex flex-col items-center gap-2.5 pt-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setStep('contact')}
                      className="w-full rounded-xl border border-border-strong bg-muted px-4 py-2.5 text-xs font-bold transition hover:bg-accent sm:w-auto"
                    >
                      ← Back
                    </button>
                    <button
                      type="button"
                      onClick={() => finish(true)}
                      disabled={!toEmail}
                      className="flex w-full flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                    >
                      <span>Submit Survey &amp; Book Call</span>
                      <Check size={16} />
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              /* CONFIRMATION */
              <div className="py-3 text-center">
                <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full border border-mint-border bg-success-bg text-success">
                  <Check size={28} />
                </div>
                <h3 id="demo-title" className="text-2xl font-extrabold">Your demo request is ready</h3>
                <p role="status" className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  Thank you, <strong className="text-foreground">{name.trim()}</strong>. Your email app should have opened with the request ready to send — send it and our specialist will contact you during{' '}
                  <strong className="text-primary">{timing}</strong> IST. Nothing is booked until you send it.
                </p>
                <div className="mt-5 space-y-2.5 rounded-2xl border border-border-strong bg-muted p-4 text-left text-xs">
                  {[
                    ['Venue & Priority:', summary],
                    ['Email:', email.trim()],
                    ['Phone / WhatsApp:', phone.trim()],
                    ['Contact Window:', timing],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{k}</span>
                      <span className="text-right font-bold">{v}</span>
                    </div>
                  ))}
                </div>
                {toEmail && (
                  <p className="mt-3 text-[11px] text-muted-foreground">
                    Nothing opened? Write to us at{' '}
                    <a href={`mailto:${toEmail}`} className="font-bold text-primary underline">
                      {toEmail}
                    </a>
                    .
                  </p>
                )}
                <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row">
                  <button type="button" onClick={() => setStep('contact')} className="w-full rounded-xl border border-border-strong bg-accent py-2.5 text-xs font-bold text-accent-foreground transition hover:bg-accent/70">
                    Edit Details
                  </button>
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
