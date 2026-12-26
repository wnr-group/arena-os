'use server'

import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@/db'
import { taxRates } from '@/db/schema'
import { requireManager, AuthError } from '@/lib/auth/guard'
import { EntitlementError, requireEntitlement } from '@/lib/platform/entitlement-guard'
import { zodErrorMessage, pgError } from '@/lib/utils/errors'

type Result = { error?: string }

function fail(e: unknown): Result {
  if (e instanceof EntitlementError) return { error: e.message }
  if (e instanceof AuthError) return { error: e.message }
  if (e instanceof z.ZodError) return { error: zodErrorMessage(e) }
  const { code } = pgError(e)
  if (code === '23505') return { error: 'That name is already in use.' }
  if (code === '23503' || code === '23001') return { error: 'This is still in use elsewhere and cannot be deleted.' }
  console.error('[tax-rates] action failed:', e)
  return { error: 'Something went wrong. Please try again.' }
}

const taxRateInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Name is required'),
  percent: z.coerce.number().min(0).max(100),
  appliesTo: z.enum(['food', 'resources', 'both']).default('food'),
  isActive: z.boolean().default(true),
})

function revalidateTaxRatePaths() {
  revalidatePath('/dashboard/settings/tax-rates')
  revalidatePath('/dashboard/menu/items')
  revalidatePath('/dashboard/settings/resources/types')
}

export async function upsertTaxRate(input: z.input<typeof taxRateInput>): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.pricing_offers')
    const v = taxRateInput.parse(input)
    await withUser(ctx.user.id, async (tx) => {
      const values = {
        tenantId: ctx.tenant.id,
        name: v.name,
        percent: v.percent.toFixed(2),
        appliesTo: v.appliesTo,
        isActive: v.isActive,
      }
      if (v.id) {
        await tx
          .update(taxRates)
          .set(values)
          .where(and(eq(taxRates.id, v.id), eq(taxRates.tenantId, ctx.tenant.id)))
      } else {
        await tx.insert(taxRates).values(values)
      }
    })
    revalidateTaxRatePaths()
    return {}
  } catch (e) {
    return fail(e)
  }
}

export async function deleteTaxRate(id: string): Promise<Result> {
  try {
    const ctx = await requireManager()
      await requireEntitlement(ctx, 'module.pricing_offers')
    await withUser(ctx.user.id, (tx) =>
      tx.delete(taxRates).where(and(eq(taxRates.id, id), eq(taxRates.tenantId, ctx.tenant.id))),
    )
    revalidateTaxRatePaths()
    return {}
  } catch (e) {
    return fail(e)
  }
}
