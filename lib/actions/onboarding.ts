'use server'

import { headers } from 'next/headers'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/session'
import { handoffUrl, mintHandoff } from '@/lib/auth/handoff'
import { INDUSTRY_VALUES } from '@/lib/industries/config'
import { createWorkspaceForUser, OnboardingError, saveBusinessDetails } from '@/lib/onboarding/service'
import { ONBOARDING_PATHS } from '@/lib/onboarding/state'
import { normalizeSlug } from '@/lib/platform/slug'
import { AccountExistsError, createAccountAndSignIn } from '@/lib/signup/account'
import { rateLimit } from '@/lib/security/rate-limit'
import { ipFromHeaders } from '@/lib/security/ip'
import { currentTenantSlug } from '@/lib/tenant/context'
import { zodErrorMessage } from '@/lib/utils/errors'

/**
 * The server actions behind the persisted onboarding flow (lib/onboarding/*).
 *
 *   registerOnboardingAccount   step 1 — the person: name, email, password
 *   saveBusiness                step 2 — the business: saved to the database as soon as it is submitted
 *   createWorkspace             step 3 — create the workspace (idempotent), then hand the browser to it
 *
 * Authentication: step 1 is the only public one (it creates the account and signs the person in). The other two
 * require a real session (getCurrentUser, not cookie presence) and act on THAT user only — the user id is never
 * a parameter, so there is no field a caller could use to write another person's onboarding row.
 *
 * Everything they accept is re-validated here; the browser's checks are conveniences.
 */

const RATE_LIMIT_MESSAGE = 'Too many attempts. Please wait a moment and try again.'

export type OnboardingActionResult = {
  ok?: true
  error?: string
  field?: 'ownerEmail' | 'slug' | null
  /** Root-domain path to continue to (after step 1 or 2). */
  next?: string
  /** Absolute URL on the workspace subdomain that signs the person in and lands them on the dashboard. */
  redirectUrl?: string
}

async function callerIp(): Promise<string> {
  return ipFromHeaders(await headers())
}

/** The signed-in user, only on the root domain — onboarding has no meaning on a workspace subdomain. */
async function rootUser() {
  if (await currentTenantSlug()) return null
  return getCurrentUser()
}

// ── step 1 ───────────────────────────────────────────────────────────────────

const accountInput = z
  .object({
    ownerName: z.string().trim().min(2, 'Enter your full name.').max(120),
    ownerEmail: z.string().trim().toLowerCase().email('Enter a valid email address.').max(255),
    ownerPassword: z.string().min(8, 'Use at least 8 characters.').max(200),
    ownerPasswordConfirm: z.string().max(200),
  })
  .refine((v) => v.ownerPassword === v.ownerPasswordConfirm, {
    message: 'The two passwords do not match.',
    path: ['ownerPasswordConfirm'],
  })

/** Create the account, sign the person in, and send them to the business step. */
export async function registerOnboardingAccount(raw: unknown): Promise<OnboardingActionResult> {
  // Validate first so a typo never burns the visitor's allowance.
  const parsed = accountInput.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? zodErrorMessage(parsed.error) }
  const v = parsed.data

  const ip = await callerIp()
  if (!rateLimit(`signup:account:${ip}`, 5, 60 * 60_000).ok || !rateLimit(`signup:account-email:${v.ownerEmail}`, 3, 60 * 60_000).ok) {
    return { error: RATE_LIMIT_MESSAGE }
  }

  try {
    await createAccountAndSignIn({ fullName: v.ownerName, email: v.ownerEmail, phone: null, password: v.ownerPassword })
    return { ok: true, next: ONBOARDING_PATHS.business }
  } catch (e) {
    if (e instanceof AccountExistsError) return { error: e.message, field: 'ownerEmail' }
    console.error('[onboarding] account signup failed:', e)
    return { error: 'Could not create your account. Please try again.' }
  }
}

// ── step 2 ───────────────────────────────────────────────────────────────────

const businessInput = z.object({
  businessName: z.string().trim().min(1, 'Enter your business name.').max(120),
  industry: z.enum(INDUSTRY_VALUES, { errorMap: () => ({ message: 'Choose a business type.' }) }),
  contactPhone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number.')),
  city: z.string().trim().min(1, 'Enter your city.').max(80),
  address: z
    .string()
    .trim()
    .max(300, 'Keep the address under 300 characters.')
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  slug: z.string().trim().min(1, 'Choose a workspace address.').max(80),
})

/** Save the business details. Safe to call again with changes until the workspace exists. */
export async function saveBusiness(raw: unknown): Promise<OnboardingActionResult> {
  const user = await rootUser()
  if (!user) return { error: 'Please sign in to continue.' }

  const parsed = businessInput.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? zodErrorMessage(parsed.error) }
  const v = parsed.data

  if (!rateLimit(`onboarding:business:${user.id}`, 30, 10 * 60_000).ok) return { error: RATE_LIMIT_MESSAGE }

  try {
    await saveBusinessDetails(user.id, {
      businessName: v.businessName,
      industry: v.industry,
      contactPhone: `+91${v.contactPhone}`,
      city: v.city,
      address: v.address ?? null,
      slug: normalizeSlug(v.slug),
    })
    return { ok: true, next: ONBOARDING_PATHS.workspace }
  } catch (e) {
    if (e instanceof OnboardingError) {
      // Already has a workspace: the right place is the dashboard, not an error.
      if (e.step === 'workspace') return { ok: true, next: ONBOARDING_PATHS.continue }
      return { error: e.message, field: e.field ?? null }
    }
    console.error('[onboarding] saving business details failed:', e)
    return { error: 'Could not save your details. Please try again.' }
  }
}

// ── step 3 ───────────────────────────────────────────────────────────────────

/**
 * Create the workspace and return where to go next. Idempotent: a second click, a retry or a second tab returns
 * the SAME workspace (lib/onboarding/service.ts explains the locking), and never restarts the demo clock.
 */
export async function createWorkspace(): Promise<OnboardingActionResult> {
  const user = await rootUser()
  if (!user) return { error: 'Please sign in to continue.' }

  if (!rateLimit(`onboarding:create:${user.id}`, 10, 10 * 60_000).ok) return { error: RATE_LIMIT_MESSAGE }

  try {
    const workspace = await createWorkspaceForUser(user.id)
    const token = await mintHandoff({ userId: user.id, tenantId: workspace.tenantId })
    return { ok: true, redirectUrl: handoffUrl(workspace.slug, token) }
  } catch (e) {
    if (e instanceof OnboardingError) {
      // A step the person has to redo: tell them where.
      return { error: e.message, field: e.field ?? null, next: e.step === 'business' ? ONBOARDING_PATHS.business : undefined }
    }
    console.error('[onboarding] workspace creation failed:', e)
    return { error: 'Could not create your workspace. Please try again.' }
  }
}
