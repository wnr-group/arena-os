'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Loader2, Timer } from 'lucide-react'
import { createWorkspace } from '@/lib/actions/onboarding'
import { INDUSTRY_CONFIG, type TenantIndustry } from '@/lib/industries/config'
import { DEMO_DURATION_SECONDS } from '@/lib/demo/clock'
import { StepBar, primaryButton, secondaryButton } from '@/components/auth/fields'

/**
 * Step 3 of 3 — review what was saved and create the workspace.
 *
 * The button is single-flight in the browser (a ref, not just `disabled`, so a fast double-click cannot slip two
 * calls through before React re-renders) — but that is only politeness: createWorkspace is idempotent on the
 * server, so even two tabs or a retry get the same workspace and never a second demo clock.
 */
export type WorkspaceReviewProps = {
  businessName: string
  industry: TenantIndustry
  contactPhone: string
  city: string
  address: string | null
  slug: string
  domain: string
}

export function WorkspaceReview(p: WorkspaceReviewProps) {
  const router = useRouter()
  const cfg = INDUSTRY_CONFIG[p.industry]
  const Icon = cfg.icon
  const inFlight = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [redirecting, setRedirecting] = useState(false)
  const [pending, start] = useTransition()

  function create() {
    if (inFlight.current) return
    inFlight.current = true
    setError(null)
    start(async () => {
      const r = await createWorkspace()
      if (r.redirectUrl) {
        setRedirecting(true)
        // A full navigation: it crosses to the workspace's own subdomain, which signs the person in with the handoff token.
        window.location.assign(r.redirectUrl)
        return
      }
      inFlight.current = false
      setError(r.error ?? 'Could not create your workspace. Please try again.')
      if (r.next) router.push(r.next)
    })
  }

  const busy = pending || redirecting
  const rows: Array<[string, string]> = [
    ['Business', p.businessName],
    ['Type', cfg.pickerLabel],
    ['Contact', `+91 ${p.contactPhone.replace(/^\+91/, '')}`],
    ['Location', [p.city, p.address].filter(Boolean).join(' · ')],
    ['Workspace address', `${p.slug}.${p.domain}`],
  ]

  return (
    <div>
      <StepBar step={3} total={3} />
      <h1 className="mt-3 text-[1.65rem] font-extrabold leading-tight tracking-tight">Review & create your workspace</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Everything below is saved. Create the workspace when you’re ready.</p>

      <div className="mt-6 rounded-2xl border border-border-strong bg-card p-4">
        <div className="flex items-center gap-3 border-b border-border pb-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-primary">
            <Icon size={20} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold">{p.businessName}</p>
            <p className="text-xs text-muted-foreground">{cfg.description}</p>
          </div>
        </div>
        <dl className="mt-3 space-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="shrink-0 text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <ul className="mt-4 flex flex-wrap gap-1.5">
          {cfg.highlights.map((h) => (
            <li key={h} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
              <Check size={12} aria-hidden /> {h}
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-4 flex items-start gap-2.5 rounded-xl border border-border-strong bg-muted/50 p-3.5 text-sm text-muted-foreground">
        <Timer size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
        <span>
          Your workspace opens with a <strong className="text-foreground">free {DEMO_DURATION_SECONDS / 60}-minute tour</strong> of the whole product, filled with sample data. The timer starts the moment it’s created.
        </span>
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="mt-6 grid grid-cols-[1fr_1.6fr] gap-3">
        <Link href="/onboarding/business" className={secondaryButton} aria-disabled={busy} tabIndex={busy ? -1 : undefined}>
          <ArrowLeft size={16} aria-hidden /> Edit
        </Link>
        <button type="button" onClick={create} disabled={busy} className={primaryButton}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
          {redirecting ? 'Opening your dashboard…' : pending ? 'Creating…' : 'Create workspace'}
        </button>
      </div>
    </div>
  )
}
