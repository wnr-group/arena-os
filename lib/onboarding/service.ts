import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { ownerDb, type DB } from '@/db'
import { memberships, onboardingProgress, tenants, users, workspaceDemos } from '@/db/schema'
import { DEMO_DURATION_SECONDS } from '@/lib/demo/clock'
import { seedSampleData, type SqlRunner } from '@/lib/demo/sample-data'
import type { TenantIndustry } from '@/lib/industries/config'
import { provisionTenantForUser } from '@/lib/platform/provision'
import { slugProblem, slugProblemMessage } from '@/lib/platform/slug'
import { pgError } from '@/lib/utils/errors'
import { orderWorkspaces, resolveOnboarding, type OnboardingDestination, type OnboardingFacts } from './state'

/**
 * Persisted onboarding: save the business details, then create the workspace — exactly once.
 *
 * Reuses, rather than reimplements: provisionTenantForUser() (the SAME transaction every tenant has ever
 * been created with), seedSampleData() (the SAME seeding path as scripts/seed-demo.ts) and the existing
 * slug rules. See lib/onboarding/state.ts for how progress is derived and why nothing is held client-side.
 */

// The workspace defaults every self-serve tenant gets (lib/actions/signup.ts documents why they are not form fields).
const DEFAULT_CURRENCY = 'INR'
const DEFAULT_TIMEZONE = 'Asia/Kolkata'

export class OnboardingError extends Error {
  constructor(
    message: string,
    /** Which step of the flow can fix this. */
    readonly step: 'business' | 'workspace',
    readonly field?: 'slug' | null,
  ) {
    super(message)
    this.name = 'OnboardingError'
  }
}

export type BusinessDetails = {
  businessName: string
  industry: TenantIndustry
  /** E.164. */
  contactPhone: string
  city: string
  address: string | null
  slug: string
}

/** What has been saved so far, for prefilling the business step. Null fields = not yet entered. */
export type BusinessDraft = {
  businessName: string | null
  industry: TenantIndustry | null
  contactPhone: string | null
  city: string | null
  address: string | null
  slug: string | null
  complete: boolean
  workspaceCreated: boolean
}

export async function readBusinessDraft(userId: string, db: DB = ownerDb): Promise<BusinessDraft> {
  const [p] = await db.select().from(onboardingProgress).where(eq(onboardingProgress.userId, userId)).limit(1)
  return {
    businessName: p?.businessName ?? null,
    industry: p?.industry ?? null,
    contactPhone: p?.contactPhone ?? null,
    city: p?.city ?? null,
    address: p?.address ?? null,
    slug: p?.slug ?? null,
    complete: !!p?.businessCompletedAt,
    workspaceCreated: !!p?.tenantId,
  }
}

/** Everything resolveOnboarding() needs, read on the owner connection (identity infrastructure). */
export async function loadOnboardingFacts(
  user: { id: string; isPlatformAdmin: boolean },
  db: DB = ownerDb,
): Promise<OnboardingFacts> {
  const rows = await db
    .select({
      tenantId: memberships.tenantId,
      slug: tenants.slug,
      role: memberships.role,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(and(eq(memberships.userId, user.id), eq(memberships.status, 'active')))

  const [p] = await db
    .select({
      businessCompletedAt: onboardingProgress.businessCompletedAt,
      tenantId: onboardingProgress.tenantId,
      tenantSlug: tenants.slug,
    })
    .from(onboardingProgress)
    .leftJoin(tenants, eq(tenants.id, onboardingProgress.tenantId))
    .where(eq(onboardingProgress.userId, user.id))
    .limit(1)

  return {
    isPlatformAdmin: user.isPlatformAdmin,
    workspaces: orderWorkspaces(rows).map(({ tenantId, slug, role }) => ({ tenantId, slug, role })),
    progress: p
      ? {
          businessComplete: !!p.businessCompletedAt,
          tenant: p.tenantId && p.tenantSlug ? { id: p.tenantId, slug: p.tenantSlug } : null,
        }
      : null,
  }
}

export async function resolveOnboardingFor(
  user: { id: string; isPlatformAdmin: boolean },
  db: DB = ownerDb,
): Promise<OnboardingDestination> {
  return resolveOnboarding(await loadOnboardingFacts(user, db))
}

/**
 * Save (or overwrite) the business details. Idempotent: the same call twice leaves the same row. Refused once the
 * workspace exists — after that the details live on the tenant and are edited from Settings, not here.
 */
export async function saveBusinessDetails(userId: string, d: BusinessDetails, db: DB = ownerDb): Promise<void> {
  const problem = slugProblem(d.slug)
  if (problem) throw new OnboardingError(slugProblemMessage(problem), 'business', 'slug')

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ tenantId: onboardingProgress.tenantId })
      .from(onboardingProgress)
      .where(eq(onboardingProgress.userId, userId))
      .for('update')
      .limit(1)
    if (existing?.tenantId) throw new OnboardingError('Your workspace has already been created.', 'workspace')

    // A courtesy check so the person hears about a taken address now rather than at the final step.
    // The UNIQUE index on tenants.slug is what actually decides, at creation time.
    const [taken] = await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, d.slug)).limit(1)
    if (taken) throw new OnboardingError('That workspace address is already taken.', 'business', 'slug')

    const values = {
      businessName: d.businessName,
      industry: d.industry,
      contactPhone: d.contactPhone,
      city: d.city,
      address: d.address,
      slug: d.slug,
    }
    await tx
      .insert(onboardingProgress)
      .values({ userId, ...values, businessCompletedAt: sql`now()` })
      .onConflictDoUpdate({
        target: onboardingProgress.userId,
        set: { ...values, businessCompletedAt: sql`coalesce(${onboardingProgress.businessCompletedAt}, now())`, updatedAt: sql`now()` },
      })
  })
}

export type CreatedWorkspace = {
  tenantId: string
  slug: string
  /** False when the workspace already existed and this call only returned it. */
  created: boolean
}

/**
 * Create the user's workspace — at most once, however many times and however concurrently this is called.
 *
 * ── Why a double-click, a retry or two tabs cannot make two workspaces ──────
 *   1. the user's onboarding_progress row is locked `FOR UPDATE`, so concurrent calls queue behind each other;
 *      the loser then sees `tenant_id` already set and simply returns that workspace.
 *   2. onboarding_progress.user_id is the PRIMARY KEY and tenant_id is UNIQUE: one workspace per onboarding
 *      row is a database fact, not just a code path.
 *   3. tenants.slug is UNIQUE, and memberships has UNIQUE(tenant_id, user_id).
 *
 * Everything — tenant, Main Branch, owner membership, expense categories, the progress link, the sample data and
 * the demo clock — is ONE transaction. The 10-minute clock is written last, from the database's own clock, after
 * the sample data is in, so "start the countdown only after successful workspace creation" is literally true:
 * a failure anywhere earlier rolls the whole thing back and no clock was ever started.
 */
export async function createWorkspaceForUser(userId: string, db: DB = ownerDb): Promise<CreatedWorkspace> {
  try {
    return await db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(onboardingProgress)
        .where(eq(onboardingProgress.userId, userId))
        .for('update')
        .limit(1)

      if (!p) throw new OnboardingError('Add your business details first.', 'business')

      if (p.tenantId) {
        const [t] = await tx.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, p.tenantId)).limit(1)
        if (t) return { tenantId: p.tenantId, slug: t.slug, created: false }
      }

      if (!p.businessCompletedAt || !p.businessName || !p.industry || !p.contactPhone || !p.city || !p.slug) {
        throw new OnboardingError('Finish your business details first.', 'business')
      }
      const industry = p.industry

      const [user] = await tx
        .select({ email: users.email, fullName: users.fullName })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      if (!user) throw new OnboardingError('Account not found.', 'business')

      const provisioned = await provisionTenantForUser(
        {
          userId,
          companyName: p.businessName,
          slug: p.slug,
          industry,
          currency: DEFAULT_CURRENCY,
          timezone: DEFAULT_TIMEZONE,
          ownerEmail: user.email,
          ownerName: user.fullName ?? user.email.split('@')[0],
          ownerPhone: p.contactPhone,
          branchCity: p.city,
          branchAddress: p.address,
          branchPhone: p.contactPhone,
          // Nobody has paid: the account is a trial until a verified payment promotes it (lib/platform/billing/lifecycle.ts).
          status: 'trial',
        },
        tx,
      )

      await tx
        .update(onboardingProgress)
        .set({ tenantId: provisioned.tenantId, updatedAt: sql`now()` })
        .where(eq(onboardingProgress.userId, userId))

      // Sample data is a nicety: if it fails, the workspace still exists and is still usable, so it runs in a
      // savepoint and its failure is logged rather than undoing a workspace the person is waiting for.
      try {
        await tx.transaction(async (sp) => {
          await seedSampleData(drizzleRunner(sp), {
            tenantId: provisioned.tenantId,
            branchId: provisioned.branchId,
            industry,
            createdByMembershipId: provisioned.membershipId,
          })
        })
      } catch (e) {
        console.error('[onboarding] sample data failed (workspace kept):', e)
      }

      // THE CLOCK STARTS HERE — last, from the database clock (clock_timestamp(), not the transaction-start now()).
      await tx.insert(workspaceDemos).values({
        tenantId: provisioned.tenantId,
        startedAt: sql`clock_timestamp()`,
        expiresAt: sql`clock_timestamp() + make_interval(secs => ${DEMO_DURATION_SECONDS})`,
        durationSeconds: DEMO_DURATION_SECONDS,
      })

      return { tenantId: provisioned.tenantId, slug: provisioned.slug, created: true }
    })
  } catch (e) {
    if (e instanceof OnboardingError) throw e
    const { code, constraint } = pgError(e)
    if (code === '23505' && (!constraint || constraint.includes('slug') || constraint.includes('tenants'))) {
      // The address was free when it was saved and is not any more.
      throw new OnboardingError('That workspace address was just taken. Please choose another.', 'business', 'slug')
    }
    throw e
  }
}

/** Adapt a drizzle transaction to the `run(sql, params)` shape seedSampleData() takes. */
export function drizzleRunner(tx: DB): SqlRunner {
  return async (text, params = []) => {
    // "$1 … $2" → alternating [text, index, text, index, …]; each placeholder becomes a bound parameter.
    const parts = text.split(/\$(\d+)/)
    const chunks = parts.map((part, i) => {
      if (i % 2 === 0) return sql.raw(part)
      const v = params[Number(part) - 1]
      return sql`${Array.isArray(v) ? pgArrayLiteral(v) : v}`
    })
    const res = await tx.execute(sql.join(chunks, sql.raw('')))
    return { rows: res.rows as Array<Record<string, string>> }
  }
}

/** A text[] as a Postgres array literal — drizzle would otherwise expand a JS array into a parenthesised list. */
function pgArrayLiteral(values: unknown[]): string {
  return `{${values.map((v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`
}
