'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/session'
import { PlatformError, requirePlatformAdmin } from '@/lib/platform/guard'
import { rateLimit } from '@/lib/security/rate-limit'
import { pgError, zodErrorMessage } from '@/lib/utils/errors'
import type { DemoSurvey } from '@/db/schema'
import {
  DEMO_WINDOW_KEYS,
  SURVEY_AUTOMATE,
  SURVEY_PROBLEMS,
  SURVEY_SYSTEMS,
  SURVEY_VENUES,
} from '@/lib/demo/constants'
import * as demo from '@/lib/demo/service'

/**
 * "Book a demo" actions. Two audiences, two gates:
 *
 *   createDemoBooking     the signed-in visitor. Needs a session (any user), is
 *                         rate limited, and only ever writes a row owned by that user.
 *   everything else       platform admins only — every export starts with
 *                         requirePlatformAdmin(), exactly like lib/actions/plan-addons.ts.
 *
 * Neither reads tenant data, and the tables are unreachable from a tenant connection.
 */

type Result = { error?: string }

function fail(e: unknown): Result {
  if (e instanceof PlatformError || e instanceof demo.DemoError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const { code } = pgError(e)
  if (code === '23P01') return { error: 'That representative already has a demo at that time.' }
  if (code === '23505') return { error: 'That already exists.' }
  if (code === '23514') return { error: 'One of the values is outside what is allowed.' }
  console.error('[demo-bookings] action failed:', e)
  return { error: 'Something went wrong. Please try again.' }
}

function revalidateAll() {
  revalidatePath('/admin/demo-bookings')
  revalidatePath('/admin/demo-calendar')
  revalidatePath('/admin/demo-availability')
}

// ── the visitor ──────────────────────────────────────────────────────────────

const keys = (opts: { key: string }[]) => opts.map((o) => o.key) as [string, ...string[]]

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined))

const demoRequest = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(100, 'Keep your name under 100 characters'),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(150),
  phone: z
    .string()
    .trim()
    .max(30, 'That phone number is too long')
    .refine((v) => /^\+?[\d\s()-]+$/.test(v) && v.replace(/\D/g, '').length >= 10 && v.replace(/\D/g, '').length <= 15, 'Enter a valid phone / WhatsApp number'),
  preferredWindow: z.enum(DEMO_WINDOW_KEYS, { errorMap: () => ({ message: 'Pick a time window' }) }),
  interest: optionalText(100),
  /** Optional, and so is every answer in it. */
  survey: z
    .object({
      venueTypes: z.array(z.enum(keys(SURVEY_VENUES))).max(SURVEY_VENUES.length).optional(),
      problem: z.enum(keys(SURVEY_PROBLEMS)).optional(),
      currentSystem: z.enum(keys(SURVEY_SYSTEMS)).optional(),
      automateFirst: z.enum(keys(SURVEY_AUTOMATE)).optional(),
      scale: optionalText(1000),
    })
    .nullish(),
})

export type DemoRequestInput = z.input<typeof demoRequest>
export type DemoRequestResult = { error?: string; reference?: string; needsSignIn?: boolean }

/** Create a pending demo request for the signed-in visitor. A skipped or partial survey never blocks it. */
export async function createDemoBooking(raw: DemoRequestInput): Promise<DemoRequestResult> {
  try {
    const user = await getCurrentUser()
    if (!user) return { error: 'Sign in to book a demo.', needsSignIn: true }
    // Validate FIRST: a typo must never burn the visitor's allowance. Only a well-formed
    // request counts toward the limit, which is there to stop a script filling the admin queue.
    const v = demoRequest.parse(raw)
    if (!rateLimit(`demo:create:${user.id}`, 5, 60 * 60_000).ok) {
      return { error: 'You have sent several requests already. Please wait a while and try again.' }
    }
    const s = v.survey
    const answered: DemoSurvey = {
      ...(s?.venueTypes && s.venueTypes.length > 0 ? { venueTypes: [...new Set(s.venueTypes)] } : {}),
      ...(s?.problem ? { problem: s.problem } : {}),
      ...(s?.currentSystem ? { currentSystem: s.currentSystem } : {}),
      ...(s?.automateFirst ? { automateFirst: s.automateFirst } : {}),
      ...(s?.scale ? { scale: s.scale } : {}),
    }
    const survey = Object.keys(answered).length > 0 ? answered : null

    const { reference } = await demo.createBooking({
      userId: user.id,
      fullName: v.fullName,
      email: v.email,
      phone: v.phone,
      preferredWindow: v.preferredWindow,
      interest: v.interest ?? null,
      survey,
    })
    revalidateAll()
    return { reference }
  } catch (e) {
    return fail(e)
  }
}

// ── platform admin ───────────────────────────────────────────────────────────

const id = z.string().uuid()
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
const timeStr = z.string().regex(/^\d{2}:\d{2}$/, 'Pick a time')

/** Free start times for one representative on one date (the schedule dialog's list). */
export async function getDemoSlots(input: { date: string; representativeId: string; bookingId?: string }): Promise<Result & { slots?: { time: string }[] }> {
  try {
    await requirePlatformAdmin()
    const v = z.object({ date: dateStr, representativeId: id, bookingId: id.optional() }).parse(input)
    const slots = await demo.availableSlots(v.date, v.representativeId, v.bookingId ?? null)
    return { slots: slots.map((s) => ({ time: s.time })) }
  } catch (e) {
    return fail(e)
  }
}

/** Confirm a pending request or reschedule a confirmed one onto a real slot. */
export async function scheduleDemo(input: { bookingId: string; representativeId: string; date: string; time: string; note?: string }): Promise<Result> {
  try {
    const admin = await requirePlatformAdmin()
    const v = z
      .object({ bookingId: id, representativeId: id, date: dateStr, time: timeStr, note: z.string().trim().max(500).optional() })
      .parse(input)
    await demo.scheduleBooking(admin.id, v)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function assignDemoRepresentative(input: { bookingId: string; representativeId: string }): Promise<Result> {
  try {
    const admin = await requirePlatformAdmin()
    const v = z.object({ bookingId: id, representativeId: id }).parse(input)
    await demo.assignRepresentative(admin.id, v.bookingId, v.representativeId)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function closeDemo(input: { bookingId: string; to: 'cancelled' | 'completed' | 'no_show'; reason?: string }): Promise<Result> {
  try {
    const admin = await requirePlatformAdmin()
    const v = z
      .object({ bookingId: id, to: z.enum(['cancelled', 'completed', 'no_show']), reason: z.string().trim().max(500).optional() })
      .parse(input)
    await demo.closeBooking(admin.id, v.bookingId, v.to, v.reason || null)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function saveDemoNotes(input: { bookingId: string; notes: string }): Promise<Result> {
  try {
    const admin = await requirePlatformAdmin()
    const v = z.object({ bookingId: id, notes: z.string().max(4000, 'Keep notes under 4000 characters') }).parse(input)
    await demo.saveNotes(admin.id, v.bookingId, v.notes)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

// ── availability settings ────────────────────────────────────────────────────

export async function saveDemoSettings(input: {
  workingDays: number[]
  workStart: string
  workEnd: string
  durationMinutes: number
  bufferMinutes: number
  minNoticeHours: number
  maxAdvanceDays: number
}): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const v = z
      .object({
        workingDays: z.array(z.number().int().min(0).max(6)).max(7),
        workStart: timeStr,
        workEnd: timeStr,
        durationMinutes: z.number().int().min(5, 'Demos are at least 5 minutes').max(240),
        bufferMinutes: z.number().int().min(0).max(120),
        minNoticeHours: z.number().int().min(0).max(720),
        maxAdvanceDays: z.number().int().min(1).max(365),
      })
      .parse(input)
    await demo.saveSettings({ ...v, timezone: (await demo.loadSettings()).timezone })
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function addDemoBlockedDate(input: { date: string; reason?: string }): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const v = z.object({ date: dateStr, reason: z.string().trim().max(200).optional() }).parse(input)
    await demo.addBlockedDate(v.date, v.reason || null)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function removeDemoBlockedDate(input: { id: string }): Promise<Result> {
  try {
    await requirePlatformAdmin()
    await demo.removeBlockedDate(id.parse(input.id))
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function addDemoBlockedSlot(input: { date: string; start: string; end: string; reason?: string }): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const v = z.object({ date: dateStr, start: timeStr, end: timeStr, reason: z.string().trim().max(200).optional() }).parse(input)
    await demo.addBlockedSlot(v.date, v.start, v.end, v.reason || null)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function removeDemoBlockedSlot(input: { id: string }): Promise<Result> {
  try {
    await requirePlatformAdmin()
    await demo.removeBlockedSlot(id.parse(input.id))
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}

/** Replace one representative's weekly hours. An empty list returns them to the global hours. */
export async function saveDemoRepHours(input: { representativeId: string; hours: { dayOfWeek: number; start: string; end: string }[] }): Promise<Result> {
  try {
    await requirePlatformAdmin()
    const v = z
      .object({
        representativeId: id,
        hours: z.array(z.object({ dayOfWeek: z.number().int().min(0).max(6), start: timeStr, end: timeStr })).max(50),
      })
      .parse(input)
    await demo.saveRepHours(v.representativeId, v.hours)
    revalidateAll()
    return {}
  } catch (e) {
    return fail(e)
  }
}
