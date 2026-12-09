import 'server-only'
import { sql } from 'drizzle-orm'
import type { DB } from '@/db'
import { CHANNEL_CREDITS, type MessageChannel } from './channels'

/**
 * Moving messaging credits — thin, typed wrappers over the SQL functions in
 * migration 0186. The rules (never below zero, one charge per message, a
 * reserve released once) live in the database, under a row lock, so they hold
 * for every caller and every degree of concurrency; nothing here re-implements
 * them.
 *
 * ── OWNER CONNECTION ONLY ───────────────────────────────────────────────────
 * Pass `ownerDb` (or a transaction on it). EXECUTE on reserve / release / credit
 * is revoked from everyone but the owner role, so these fail on the restricted
 * app connection — by design: a business can never move its own credits.
 */

export type ReserveResult =
  | { ok: true; ledgerId: string; balance: number; alreadyReserved: boolean }
  | { ok: false; reason: 'disabled' | 'insufficient' | 'no_settings'; balance: number }

/** Credits to reserve for one message on `channel`. */
export function creditsFor(channel: MessageChannel): number {
  return CHANNEL_CREDITS[channel]
}

/**
 * Take `credits` for message `messageId`. Idempotent per message: a retry
 * returns the original reserve (`alreadyReserved`) and charges nothing more.
 * Refuses — without throwing — when either switch is off or the balance is short.
 */
export async function reserveCredits(
  db: DB,
  tenantId: string,
  messageId: string,
  credits: number,
): Promise<ReserveResult> {
  const res = await db.execute<{
    r_ok: boolean
    r_reason: string
    r_ledger_id: string | null
    r_balance: number
  }>(sql`select * from public.messaging_reserve(${tenantId}::uuid, ${messageId}::uuid, ${credits}::int)`)
  const row = res.rows[0]
  if (row.r_ok && row.r_ledger_id) {
    return {
      ok: true,
      ledgerId: row.r_ledger_id,
      balance: row.r_balance,
      alreadyReserved: row.r_reason === 'already_reserved',
    }
  }
  return { ok: false, reason: row.r_reason as 'disabled' | 'insufficient' | 'no_settings', balance: row.r_balance }
}

export type ReleaseResult = { released: boolean; credits: number; balance: number }

/**
 * Give a reserve back (the message was skipped or failed). Releasing the same
 * reserve twice returns the credits once; the repeat reports `released: false`.
 */
export async function releaseCredits(db: DB, reserveLedgerId: string, note?: string): Promise<ReleaseResult> {
  const res = await db.execute<{ r_released: boolean; r_credits: number; r_balance: number }>(
    sql`select * from public.messaging_release(${reserveLedgerId}::uuid, ${note ?? null}::text)`,
  )
  const row = res.rows[0]
  return { released: row.r_released, credits: row.r_credits, balance: row.r_balance }
}

/** The live balance. 0 for an unknown business. Runs under whatever RLS the handle has. */
export async function getBalance(db: DB, tenantId: string): Promise<number> {
  const res = await db.execute<{ b: number }>(sql`select public.messaging_balance(${tenantId}::uuid) as b`)
  return Number(res.rows[0]?.b ?? 0)
}

export type ManualCreditInput = {
  tenantId: string
  kind: 'top_up' | 'adjustment'
  /** top_up: > 0. adjustment: non-zero, negative to take credits away. */
  credits: number
  /** top_up only. */
  rupeesReceived?: number
  note?: string
  /** A double-submitted form carries the same key and is applied once. */
  idempotencyKey: string
  actor: { userId: string; email: string }
}

export type ManualCreditResult =
  | { ok: true; replayed: boolean; ledgerId: string; balance: number }
  | { ok: false; reason: 'below_zero' | 'invalid' | 'no_settings'; balance: number }

/** A platform admin's top-up or manual correction. */
export async function applyManualCredit(db: DB, input: ManualCreditInput): Promise<ManualCreditResult> {
  const res = await db.execute<{
    r_ok: boolean
    r_reason: string
    r_replayed: boolean
    r_ledger_id: string | null
    r_balance: number
  }>(sql`select * from public.messaging_credit(
    ${input.tenantId}::uuid, ${input.kind}::text, ${input.credits}::int,
    ${input.rupeesReceived ?? null}::numeric, ${input.actor.userId}::uuid,
    ${input.actor.email}::text, ${input.note ?? null}::text, ${input.idempotencyKey}::text)`)
  const row = res.rows[0]
  if (row.r_ok && row.r_ledger_id) {
    return { ok: true, replayed: row.r_replayed, ledgerId: row.r_ledger_id, balance: row.r_balance }
  }
  return { ok: false, reason: row.r_reason as 'below_zero' | 'invalid' | 'no_settings', balance: row.r_balance }
}
