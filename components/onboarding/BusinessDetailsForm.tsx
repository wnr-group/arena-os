'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Building2, Loader2, MapPin } from 'lucide-react'
import { saveBusiness } from '@/lib/actions/onboarding'
import type { TenantIndustry } from '@/lib/industries/config'
import { normalizeSlug, suggestSlug } from '@/lib/platform/slug'
import { PhoneField, StepBar, TextField, primaryButton } from '@/components/auth/fields'
import { IndustryPicker, WorkspaceAddressField, useSlugAvailability } from '@/components/signup/business-fields'

/**
 * Step 2 of 3 — the business details. Saved to the database the moment they are submitted, so a refresh,
 * a logout/login or another browser comes back to this form already filled in (the server page passes the draft).
 * Nothing here is held only in the browser.
 */
export type BusinessDraftProps = {
  businessName: string | null
  industry: TenantIndustry | null
  /** E.164 as stored. */
  contactPhone: string | null
  city: string | null
  address: string | null
  slug: string | null
  /** True once these have been saved before — the button then reads "Save & continue". */
  complete: boolean
}

export function BusinessDetailsForm({ draft, domain }: { draft: BusinessDraftProps; domain: string }) {
  const router = useRouter()
  const [businessName, setBusinessName] = useState(draft.businessName ?? '')
  const [industry, setIndustry] = useState<TenantIndustry>(draft.industry ?? 'gaming_cafe')
  const [phone, setPhone] = useState((draft.contactPhone ?? '').replace(/^\+91/, ''))
  const [city, setCity] = useState(draft.city ?? '')
  const [address, setAddress] = useState(draft.address ?? '')
  const [slug, setSlug] = useState(draft.slug ?? '')
  // A previously saved address is the person's choice — do not overwrite it as they retype the name.
  const [slugTouched, setSlugTouched] = useState(!!draft.slug)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [slugServerError, setSlugServerError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (!slugTouched) setSlug(suggestSlug(businessName))
  }, [businessName, slugTouched])

  const { availability, availabilityError, localProblem } = useSlugAvailability(slug)

  const errs = {
    name: businessName.trim() ? null : 'Enter your business name.',
    phone: /^[6-9]\d{9}$/.test(phone) ? null : 'Enter a 10-digit mobile number starting with 6–9.',
    city: city.trim() ? null : 'Enter your city.',
  }
  const ok = !errs.name && !errs.phone && !errs.city && !!slug && !localProblem && availability !== 'taken'

  function submit() {
    setShowErrors(true)
    if (!ok) return
    setError(null)
    setSlugServerError(null)
    start(async () => {
      const r = await saveBusiness({ businessName, industry, contactPhone: phone, city, address, slug: normalizeSlug(slug) })
      if (r.error) {
        if (r.field === 'slug') setSlugServerError(r.error)
        else setError(r.error)
        return
      }
      router.push(r.next ?? '/onboarding/workspace')
    })
  }

  return (
    <div>
      <StepBar step={2} total={3} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        noValidate
      >
        <h1 className="mt-3 text-[1.65rem] font-extrabold leading-tight tracking-tight">Tell us about your business</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {draft.complete ? 'These are saved — change anything you like.' : 'We’ll set your workspace up for your kind of business.'}
        </p>

        <div className="mt-6 space-y-4">
          <TextField
            label="Business name"
            icon={Building2}
            autoFocus
            maxLength={120}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="Neon Arena"
            error={showErrors ? errs.name : null}
          />

          <IndustryPicker value={industry} onChange={setIndustry} />

          <PhoneField label="Business contact number" value={phone} onChange={setPhone} error={showErrors ? errs.phone : null} />

          <TextField
            label="City"
            icon={MapPin}
            autoComplete="address-level2"
            maxLength={80}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Bengaluru"
            error={showErrors ? errs.city : null}
          />

          <TextField
            label="Address (optional)"
            autoComplete="street-address"
            maxLength={300}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="12, MG Road, Indiranagar"
          />

          <WorkspaceAddressField
            slug={slug}
            onChange={(v) => {
              setSlugTouched(true)
              setSlug(v)
              setSlugServerError(null)
            }}
            domain={domain}
            availability={availability}
            availabilityError={availabilityError}
            localProblem={localProblem}
            serverError={slugServerError}
          />

          {error && (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <div className="mt-6">
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending && <Loader2 size={16} className="animate-spin" aria-hidden />}
            {pending ? 'Saving…' : draft.complete ? 'Save & continue' : 'Continue'}
            {!pending && <ArrowRight size={16} aria-hidden />}
          </button>
        </div>
      </form>
    </div>
  )
}
