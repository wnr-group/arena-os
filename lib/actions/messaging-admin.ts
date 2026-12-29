'use server'

import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { ownerDb } from '@/db'
import { messagingSettings } from '@/db/schema'
import { requirePlatformAdmin, PlatformError } from '@/lib/platform/guard'
import { applyManualCredit } from '@/lib/messaging/credits'
import { recordPlatformOverride, type PlatformActor } from '@/lib/platform/billing/audit'
import { zodErrorMessage } from '@/lib/utils/errors'

/**
 * Platform-admin control of messaging: the per-business enable switch, credit
 * top-ups and manual corrections.
 *
 * EVERY export begins with `await requirePlatformAdmin()` — before parsing
 * input, before touching a row. A server action is a public POST endpoint; a
 * hidden button or the /admin layout is not a boundary. The actor is resolved
 * from the session, never taken from input. A tenant owner or staff member who
 * crafts the request gets "Platform administrators only." and nothing happens.
 *
 * Every change writes one audit_log row in the SAME transaction as the change.
 * Credit moves go through the messaging_credit() SQL function, which locks the
 * balance, refuses to go below zero, and applies a repeated idempotency key once.
 */

type Result = { error?: string; success?: true; notice?: string }

function fail(e: unknown, op: string): Result {
  if (e instanceof PlatformError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  console.error(`[messaging-admin] ${op} failed:`, e instanceof Error ? e.name : 'unknown error')
  return { error: 'Something went wrong. Please try again.' }
}

async function actor(): Promise<PlatformActor> {
  const user = await requirePlatformAdmin()
  return { userId: user.id, email: user.email }
}

function refresh(tenantId: string) {
  revalidatePath('/admin/messaging')
  revalidatePath(`/admin/companies/${tenantId}`)
  revalidatePath('/dashboard/settings/messaging')
}

const enableInput = z.object({ tenantId: z.string().uuid(), enabled: z.boolean() })

export async function setPlatformMessaging(input: z.input<typeof enableInput>): Promise<Result> {
  try {
    const who = await actor()
    const v = enableInput.parse(input)

    const changed = await ownerDb.transaction(async (tx) => {
      const [before] = await tx
        .select({ platformEnabled: messagingSettings.platformEnabled })
        .from(messagingSettings)
        .where(eq(messagingSettings.tenantId, v.tenantId))
        .for('update')
      if (!before) return null
      await tx
        .update(messagingSettings)
        .set({ platformEnabled: v.enabled })
        .where(eq(messagingSettings.tenantId, v.tenantId))
      await recordPlatformOverride(tx, who, {
        tenantId: v.tenantId,
        action: v.enabled ? 'messaging_enable' : 'messaging_disable',
        entityType: 'messaging_settings',
        entityId: v.tenantId,
        before: { platformEnabled: before.platformEnabled },
        after: { platformEnabled: v.enabled },
      })
      return true
    })
    if (!changed) return { error: 'That business no longer exists.' }

    refresh(v.tenantId)
    return { success: true }
  } catch (e) {
    return fail(e, 'setPlatformMessaging')
  }
}

const topUpInput = z.object({
  tenantId: z.string().uuid(),
  credits: z.coerce.number().int().min(1, 'Enter at least 1 credit.').max(10_000_000),
  rupeesReceived: z.coerce.number().min(0, 'Rupees received cannot be negative.').max(100_000_000),
  note: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().uuid(),
})

/** Add credits a business has paid for. A double submit (same key) adds them once. */
export async function addMessagingCredits(input: z.input<typeof topUpInput>): Promise<Result> {
  try {
    const who = await actor()
    const v = topUpInput.parse(input)

    const res = await ownerDb.transaction(async (tx) => {
      const r = await applyManualCredit(tx, {
        tenantId: v.tenantId,
        kind: 'top_up',
        credits: v.credits,
        rupeesReceived: v.rupeesReceived,
        note: v.note,
        idempotencyKey: v.idempotencyKey,
        actor: who,
      })
      if (r.ok && !r.replayed) {
        await recordPlatformOverride(tx, who, {
          tenantId: v.tenantId,
          action: 'messaging_top_up',
          entityType: 'messaging_credit_ledger',
          entityId: r.ledgerId,
          before: { balance: r.balance - v.credits },
          after: { credits: v.credits, rupeesReceived: v.rupeesReceived, note: v.note ?? null, balance: r.balance },
        })
      }
      return r
    })
    if (!res.ok) return { error: 'Could not add those credits.' }

    refresh(v.tenantId)
    return res.replayed
      ? { success: true, notice: 'Those credits were already added.' }
      : { success: true }
  } catch (e) {
    return fail(e, 'addMessagingCredits')
  }
}

const adjustInput = z.object({
  tenantId: z.string().uuid(),
  credits: z.coerce
    .number()
    .int()
    .refine((n) => n !== 0, 'Enter a number other than 0.')
    .refine((n) => Math.abs(n) <= 10_000_000, 'That is too many credits.'),
  reason: z.string().trim().min(3, 'A reason is required.').max(500),
  idempotencyKey: z.string().uuid(),
})

/** Manual correction, + or −. Needs a reason; cannot take the balance below zero. */
export async function adjustMessagingCredits(input: z.input<typeof adjustInput>): Promise<Result> {
  try {
    const who = await actor()
    const v = adjustInput.parse(input)

    const res = await ownerDb.transaction(async (tx) => {
      const r = await applyManualCredit(tx, {
        tenantId: v.tenantId,
        kind: 'adjustment',
        credits: v.credits,
        note: v.reason,
        idempotencyKey: v.idempotencyKey,
        actor: who,
      })
      if (r.ok && !r.replayed) {
        await recordPlatformOverride(tx, who, {
          tenantId: v.tenantId,
          action: 'messaging_adjust',
          entityType: 'messaging_credit_ledger',
          entityId: r.ledgerId,
          before: { balance: r.balance - v.credits },
          after: { credits: v.credits, reason: v.reason, balance: r.balance },
        })
      }
      return r
    })
    if (!res.ok) {
      return {
        error:
          res.reason === 'below_zero'
            ? `That would take the balance below zero (current balance: ${res.balance}).`
            : 'Could not apply that correction.',
      }
    }

    refresh(v.tenantId)
    return res.replayed
      ? { success: true, notice: 'That correction was already applied.' }
      : { success: true }
  } catch (e) {
    return fail(e, 'adjustMessagingCredits')
  }
}
