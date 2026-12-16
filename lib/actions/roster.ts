'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { withUser } from '@/db'
import { requireManager, AuthError } from '@/lib/auth/guard'
import { zodErrorMessage, pgError } from '@/lib/utils/errors'
import { listShiftHistory, type HistoryEntry } from '@/lib/roster/data'
import type { RosterIssue } from '@/lib/roster/rules'
import {
  applyBulkCore,
  assignDailyShiftCore,
  cancelShiftCore,
  countTemplateSyncTargets,
  previewBulkCore,
  removeShiftCore,
  RosterError,
  saveRecurringCore,
  saveShiftCore,
  saveTemplateCore,
  setRecurringStatusCore,
  setTemplateActiveCore,
  type BatchSummary,
  type GenerationSummary,
  type TemplateSyncSummary,
} from '@/lib/roster/service'

/**
 * Roster actions. Every one is manager-only (owner / manager), re-checked here
 * on the server regardless of what the page showed, and every id from the
 * browser is re-verified against the tenant inside the service.
 */
type Result<T = object> = ({ error?: string; needsOverride?: boolean; issues?: RosterIssue[] }) & T

function fail(e: unknown): { error: string } {
  if (e instanceof AuthError || e instanceof RosterError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const { code } = pgError(e)
  if (code === '23505') return { error: 'That already exists.' }
  console.error('[roster] action failed:', e)
  return { error: 'Something went wrong. Please try again.' }
}

const uuid = z.string().uuid()
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.')
const timeStr = z.string().regex(/^\d{2}:\d{2}$/, 'Enter a time as HH:MM.')
const category = z.enum(['morning', 'evening', 'night'])
const breakMinutes = z.number().int().min(0).max(480)

async function run<T>(fn: (ctx: Awaited<ReturnType<typeof requireManager>>, tx: Parameters<Parameters<typeof withUser>[1]>[0]) => Promise<T>): Promise<T> {
  const ctx = await requireManager()
  const out = await withUser(ctx.user.id, (tx) => fn(ctx, tx))
  revalidatePath('/dashboard/roster')
  return out
}
const actorOf = (ctx: { tenant: { id: string }; membershipId: string }) => ({ tenantId: ctx.tenant.id, membershipId: ctx.membershipId })

// ── shifts ──────────────────────────────────────────────────────────────────

const saveShiftInput = z
  .object({
    id: uuid.optional(),
    membershipId: uuid,
    branchId: uuid,
    date: dateStr,
    kind: z.enum(['work', 'weekly_off']),
    templateId: uuid.nullish(),
    starts: timeStr.nullish(),
    ends: timeStr.nullish(),
    type: category.nullish(),
    shiftName: z.string().trim().max(60).nullish(),
    breakMinutes: breakMinutes.optional(),
    breakPaid: z.boolean().optional(),
    note: z.string().trim().max(500).nullish(),
    overrideReason: z.string().trim().max(300).nullish(),
    /**
     * Also repeat this named shift daily from this date on (see assignDailyShiftCore).
     * Only for a NEW shift from a template: editing a shift never changes the
     * employee's pattern. Saved in the same transaction as the shift itself, so
     * either both happen or neither does.
     */
    repeatDaily: z.boolean().optional(),
  })
  .refine((v) => !v.repeatDaily || (v.kind === 'work' && !!v.templateId && !v.id), {
    message: 'Only a new shift from a template can repeat daily.',
  })

export async function saveShift(input: z.input<typeof saveShiftInput>): Promise<Result<{ id?: string; summary?: GenerationSummary }>> {
  try {
    const v = saveShiftInput.parse(input)
    return await run(async (ctx, tx) => {
      const { repeatDaily, ...shift } = v
      const out = await saveShiftCore(tx, actorOf(ctx), shift)
      if (!out.ok) return { error: out.error, needsOverride: out.needsOverride, issues: out.issues }
      if (!repeatDaily) return { id: out.id }
      // A failure here throws, which rolls the whole transaction back — the shift
      // above is not kept without its repeat.
      const daily = await assignDailyShiftCore(tx, actorOf(ctx), {
        membershipId: shift.membershipId,
        branchId: shift.branchId,
        date: shift.date,
        templateId: shift.templateId!,
      })
      return { id: out.id, summary: daily.summary }
    })
  } catch (e) {
    return fail(e)
  }
}

const reasonInput = z.object({ id: uuid, reason: z.string().trim().max(300).nullish() })

/** Keep the shift on the roster as cancelled. */
export async function cancelShift(input: z.input<typeof reasonInput>): Promise<Result> {
  try {
    const v = reasonInput.parse(input)
    await run((ctx, tx) => cancelShiftCore(tx, actorOf(ctx), v.id, v.reason))
    return {}
  } catch (e) {
    return fail(e)
  }
}

/** Remove a shift (a generated one is cancelled instead, so it is not regenerated). */
export async function removeShift(input: z.input<typeof reasonInput>): Promise<Result<{ outcome?: 'deleted' | 'cancelled' }>> {
  try {
    const v = reasonInput.parse(input)
    return { outcome: await run((ctx, tx) => removeShiftCore(tx, actorOf(ctx), v.id, v.reason)) }
  } catch (e) {
    return fail(e)
  }
}

export async function getShiftHistory(shiftId: string): Promise<Result<{ entries?: HistoryEntry[] }>> {
  try {
    const ctx = await requireManager()
    return { entries: await listShiftHistory(ctx, uuid.parse(shiftId)) }
  } catch (e) {
    return fail(e)
  }
}

// ── templates ───────────────────────────────────────────────────────────────

const templateInput = z.object({
  id: uuid.optional(),
  branchId: uuid.nullable(),
  name: z.string().trim().min(1, 'Give the shift a name.').max(60),
  type: category,
  starts: timeStr,
  ends: timeStr,
  breakMinutes,
  breakPaid: z.boolean(),
  description: z.string().trim().max(300).nullish(),
  color: z.string().trim().max(20).nullish(),
})

/**
 * Saving an EDITED template also refreshes the future shifts generated from it
 * (see syncGeneratedShifts); `sync` reports how many and which were left alone.
 */
export async function saveShiftTemplate(
  input: z.input<typeof templateInput>,
): Promise<Result<{ id?: string; sync?: TemplateSyncSummary | null }>> {
  try {
    const v = templateInput.parse(input)
    const out = await run((ctx, tx) => saveTemplateCore(tx, actorOf(ctx), v))
    return { id: out.id, sync: out.sync }
  } catch (e) {
    const { code } = pgError(e)
    if (code === '23505') return { error: 'A shift with that name already exists.' }
    return fail(e)
  }
}

/** How many future generated shifts editing this template would refresh - for the confirm. */
export async function countTemplateFutureShifts(input: { id: string }): Promise<Result<{ count?: number }>> {
  try {
    const v = z.object({ id: uuid }).parse(input)
    return { count: await run((ctx, tx) => countTemplateSyncTargets(tx, actorOf(ctx), v.id)) }
  } catch (e) {
    return fail(e)
  }
}

export async function setShiftTemplateActive(input: { id: string; isActive: boolean }): Promise<Result> {
  try {
    const v = z.object({ id: uuid, isActive: z.boolean() }).parse(input)
    await run((ctx, tx) => setTemplateActiveCore(tx, actorOf(ctx), v.id, v.isActive))
    return {}
  } catch (e) {
    return fail(e)
  }
}

// ── recurring ───────────────────────────────────────────────────────────────

const recurringInput = z.object({
  id: uuid.optional(),
  membershipId: uuid,
  branchId: uuid,
  effectiveFrom: dateStr,
  effectiveTo: dateStr.nullish(),
  note: z.string().trim().max(300).nullish(),
  days: z
    .array(z.object({ weekday: z.number().int().min(1).max(7), kind: z.enum(['shift', 'off']), templateId: uuid.nullish() }))
    .max(7),
})

export async function saveRecurringSchedule(input: z.input<typeof recurringInput>): Promise<Result<{ id?: string; summary?: GenerationSummary }>> {
  try {
    const v = recurringInput.parse(input)
    return await run((ctx, tx) => saveRecurringCore(tx, actorOf(ctx), v))
  } catch (e) {
    return fail(e)
  }
}

export async function assignDailyShift(input: { membershipId: string; branchId: string; date: string; templateId: string }): Promise<Result<{ summary?: GenerationSummary }>> {
  try {
    const v = z.object({ membershipId: uuid, branchId: uuid, date: dateStr, templateId: uuid }).parse(input)
    return { summary: (await run((ctx, tx) => assignDailyShiftCore(tx, actorOf(ctx), v))).summary }
  } catch (e) {
    return fail(e)
  }
}

export async function setRecurringScheduleStatus(input: {
  id: string
  action: 'pause' | 'resume' | 'end'
  endDate?: string | null
}): Promise<Result<{ summary?: GenerationSummary | null }>> {
  try {
    const v = z.object({ id: uuid, action: z.enum(['pause', 'resume', 'end']), endDate: dateStr.nullish() }).parse(input)
    return { summary: await run((ctx, tx) => setRecurringStatusCore(tx, actorOf(ctx), v.id, v.action, v.endDate)) }
  } catch (e) {
    return fail(e)
  }
}

// ── bulk ────────────────────────────────────────────────────────────────────

const bulkInput = z.object({
  branchId: uuid,
  membershipIds: z.array(uuid).min(1, 'Select at least one employee.').max(200),
  from: dateStr,
  to: dateStr,
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, 'Choose at least one weekday.'),
  templateId: z.union([uuid, z.literal('off')]),
})

export async function previewBulkAssign(input: z.input<typeof bulkInput>): Promise<Result<{ summary?: BatchSummary & { total: number } }>> {
  try {
    const v = bulkInput.parse(input)
    return { summary: await run((ctx, tx) => previewBulkCore(tx, actorOf(ctx), v)) }
  } catch (e) {
    return fail(e)
  }
}

export async function applyBulkAssign(input: z.input<typeof bulkInput>): Promise<Result<{ summary?: BatchSummary }>> {
  try {
    const v = bulkInput.parse(input)
    return { summary: await run((ctx, tx) => applyBulkCore(tx, actorOf(ctx), v)) }
  } catch (e) {
    return fail(e)
  }
}
