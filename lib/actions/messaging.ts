'use server'

import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@/db'
import { auditLog, messagingSettings } from '@/db/schema'
import { requireManager, AuthError } from '@/lib/auth/guard'
import { EntitlementError, requireEntitlement } from '@/lib/platform/entitlement-guard'
import { zodErrorMessage } from '@/lib/utils/errors'

/**
 * The business's own messaging switch + low-balance threshold.
 *
 * Owner and manager only, enforced here (requireManager) AND in the database:
 * arena_app holds UPDATE on exactly these two columns, behind an
 * auth_is_manager RLS policy. Credits and the platform switch are not writable
 * from this connection at all, whatever this file does.
 *
 * The tenant comes from the session context, never from input.
 */

type Result = { error?: string; success?: true }

function fail(e: unknown, op: string): Result {
  if (e instanceof AuthError) return { error: e.message }
  if (e instanceof EntitlementError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  console.error(`[messaging] ${op} failed:`, e instanceof Error ? e.name : 'unknown error')
  return { error: 'Something went wrong. Please try again.' }
}

export async function setMessagingEnabled(enabled: boolean): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.messaging')
    const on = z.boolean().parse(enabled)

    const err = await withUser(ctx.user.id, async (tx) => {
      const [s] = await tx
        .select({
          platformEnabled: messagingSettings.platformEnabled,
          ownerEnabled: messagingSettings.ownerEnabled,
        })
        .from(messagingSettings)
        .where(eq(messagingSettings.tenantId, ctx.tenant.id))
        .limit(1)
      if (!s) return 'Messaging is not set up for this business.'
      if (on && !s.platformEnabled) return 'Messaging has not been enabled for your business yet.'

      await tx
        .update(messagingSettings)
        .set({ ownerEnabled: on })
        .where(eq(messagingSettings.tenantId, ctx.tenant.id))
      await tx.insert(auditLog).values({
        tenantId: ctx.tenant.id,
        actorMembershipId: ctx.membershipId,
        action: on ? 'messaging_owner_on' : 'messaging_owner_off',
        entityType: 'messaging_settings',
        entityId: ctx.tenant.id,
        before: { ownerEnabled: s.ownerEnabled },
        after: { ownerEnabled: on },
      })
      return null
    })
    if (err) return { error: err }

    revalidatePath('/dashboard/settings/messaging')
    return { success: true }
  } catch (e) {
    return fail(e, 'setEnabled')
  }
}

const thresholdSchema = z.coerce.number().int().min(0).max(1_000_000)

export async function setLowBalanceThreshold(value: number): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.messaging')
    const threshold = thresholdSchema.parse(value)

    await withUser(ctx.user.id, async (tx) => {
      await tx
        .update(messagingSettings)
        .set({ lowBalanceThreshold: threshold })
        .where(eq(messagingSettings.tenantId, ctx.tenant.id))
    })

    revalidatePath('/dashboard/settings/messaging')
    return { success: true }
  } catch (e) {
    return fail(e, 'setThreshold')
  }
}
