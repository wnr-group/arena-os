import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { authHandoffs, memberships } from '@/db/schema'
import { publicTenantUrl } from '@/lib/tenant/subdomain'

/**
 * Cross-subdomain sign-in handoff.
 *
 * ── The problem ─────────────────────────────────────────────────────────────
 * Onboarding runs on the ROOT domain, the workspace lives on `{slug}.{root}`, and the session cookie has
 * no `domain` attribute — it is host-only — so a session minted on the root domain is never sent to the
 * subdomain. Widening the cookie to a wildcard would change how EVERY existing session is scoped
 * (including the platform admin's), so it is deliberately left alone.
 *
 * ── The mechanism ───────────────────────────────────────────────────────────
 * The root domain mints a random token for (user, tenant) and redirects the browser to
 * `{slug}.{root}/auth/handoff?token=…`. That route redeems it ONCE and creates the subdomain's own
 * ordinary session through the existing createSession(). So:
 *
 *   hashed      only the SHA-256 is stored; a database read never yields a usable token
 *   short-lived ~60 seconds, measured by the DATABASE clock
 *   single-use  redeemed by one atomic `UPDATE … WHERE used_at IS NULL … RETURNING`, so two
 *               concurrent redemptions cannot both win
 *   bound       to one tenant — it is refused on any other host — and to a user who must STILL be an
 *               active member of that tenant when it is redeemed
 *
 * It grants nothing a login would not: it is a login the user already completed, carried one hop.
 */

export const HANDOFF_TTL_SECONDS = 60

export function hashHandoffToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Mint a handoff token. Returns the RAW token — it exists nowhere else and is never stored. */
export async function mintHandoff(
  input: { userId: string; tenantId: string },
  db: DB = ownerDb,
): Promise<string> {
  const token = randomBytes(32).toString('hex')
  await db.insert(authHandoffs).values({
    tokenHash: hashHandoffToken(token),
    userId: input.userId,
    tenantId: input.tenantId,
    expiresAt: sql`now() + make_interval(secs => ${HANDOFF_TTL_SECONDS})`,
  })
  // Housekeeping so the table does not grow without bound; anything this old is useless to everyone.
  await db.delete(authHandoffs).where(sql`${authHandoffs.expiresAt} < now() - interval '1 day'`)
  return token
}

/** The absolute URL on the workspace's own subdomain that redeems `token`. */
export function handoffUrl(slug: string, token: string): string {
  return publicTenantUrl(slug, `/auth/handoff?token=${encodeURIComponent(token)}`)
}

/**
 * Redeem a token on the host serving `tenantSlug`. Returns the user to sign in, or null when the token is
 * unknown, expired, already used, minted for a different workspace, or its user is no longer an active member.
 * The token is consumed in every case where it was valid on its face, so a failed membership check cannot be retried.
 */
export async function redeemHandoff(
  token: string,
  tenantSlug: string,
  db: DB = ownerDb,
): Promise<{ userId: string; tenantId: string } | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null

  const res = await db.execute<{ user_id: string; tenant_id: string }>(sql`
    update public.auth_handoffs h
       set used_at = now()
      from public.tenants t
     where h.token_hash = ${hashHandoffToken(token)}
       and h.used_at is null
       and h.expires_at > now()
       and t.id = h.tenant_id
       and t.slug = ${tenantSlug}
    returning h.user_id, h.tenant_id
  `)
  const row = res.rows[0]
  if (!row) return null

  const [member] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, row.tenant_id),
        eq(memberships.userId, row.user_id),
        eq(memberships.status, 'active'),
      ),
    )
    .limit(1)
  if (!member) return null

  return { userId: row.user_id, tenantId: row.tenant_id }
}
