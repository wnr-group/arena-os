import 'server-only'
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, or, isNull, sql, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type * as schema from '@/db/schema'
import {
  auditLog,
  branches,
  memberships,
  recurringScheduleDays,
  recurringSchedules,
  shiftHistory,
  shiftTemplates,
  shifts,
  tenants,
} from '@/db/schema'
import { todayInZone } from '@/lib/booking/time'
import {
  addDaysISO,
  dateRangesIntersect,
  datesInRange,
  evaluateCandidate,
  hasError,
  hhmm,
  movedPlaceholderNote,
  inferShiftType,
  isoWeekday,
  isValidDate,
  validateDateRange,
  validateShiftTimes,
  warningsOf,
  type RosterIssue,
  type ShiftCategory,
  type ShiftKind,
  type ShiftLike,
} from './rules'

/**
 * Roster write paths — every one runs inside the caller's transaction, takes a
 * row lock on the affected employees so two admins cannot both pass the
 * overlap check, and verifies tenant / branch / employee ownership itself:
 * ids from the browser are never trusted.
 *
 * Roster is planning only. Nothing here reads or writes `attendance`.
 */
type Db = NodePgDatabase<typeof schema>

/** `membershipId` is null for the system itself (the daily generation job). */
export type Actor = { tenantId: string; membershipId: string | null }
export type ShiftSource = 'manual' | 'recurring' | 'copy' | 'bulk'

/** Look this many days ahead when generating recurring shifts on demand. */
export const GENERATION_HORIZON_DAYS = 56

export class RosterError extends Error {}

// ── context lookups ─────────────────────────────────────────────────────────

/** The branch, verified to belong to the tenant, with its effective timezone. */
export async function loadBranch(tx: Db, tenantId: string, branchId: string) {
  const [row] = await tx
    .select({
      id: branches.id,
      name: branches.name,
      status: branches.status,
      timezone: sql<string>`coalesce(${branches.timezone}, ${tenants.timezone})`,
    })
    .from(branches)
    .innerJoin(tenants, eq(tenants.id, branches.tenantId))
    .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId)))
    .limit(1)
  if (!row) throw new RosterError('Branch not found.')
  return row
}

async function lockMembers(tx: Db, tenantId: string, ids: string[]) {
  if (ids.length === 0) return
  // A stable order keeps two concurrent callers from deadlocking each other.
  await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), inArray(memberships.id, [...new Set(ids)])))
    .orderBy(asc(memberships.id))
    .for('update')
}

export async function history(
  tx: Db,
  actor: Actor,
  rows: {
    shiftId: string | null
    membershipId: string
    branchId: string
    shiftDate: string
    action: string
    before?: Record<string, unknown> | null
    after?: Record<string, unknown> | null
    reason?: string | null
  }[],
) {
  // ~10 bind parameters per row: a bulk assign (200 people over 33+ days, every
  // weekday) is one history row per created shift, so one statement would pass
  // Postgres's 65,535 limit. Same chunking as insertPlacements.
  for (let i = 0; i < rows.length; i += HISTORY_CHUNK) {
    await tx.insert(shiftHistory).values(
      rows.slice(i, i + HISTORY_CHUNK).map((r) => ({
        tenantId: actor.tenantId,
        shiftId: r.shiftId,
        membershipId: r.membershipId,
        branchId: r.branchId,
        shiftDate: r.shiftDate,
        action: r.action,
        before: r.before ?? null,
        after: r.after ?? null,
        reason: r.reason ?? null,
        actorMembershipId: actor.membershipId,
      })),
    )
  }
}

const HISTORY_CHUNK = 2000

async function audit(
  tx: Db,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string | null,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  await tx.insert(auditLog).values({
    tenantId: actor.tenantId,
    actorMembershipId: actor.membershipId,
    action,
    entityType,
    entityId,
    before,
    after,
  })
}

// ── placements & planning ───────────────────────────────────────────────────

export type Placement = {
  membershipId: string
  date: string
  kind: ShiftKind
  starts: string | null
  ends: string | null
  type: ShiftCategory | null
  templateId: string | null
  shiftName: string | null
  breakMinutes: number
  breakPaid: boolean
  note?: string | null
  source: ShiftSource
  recurringScheduleId?: string | null
}

export type PlanStatus = 'ok' | 'duplicate' | 'conflict' | 'inactive' | 'wrong_branch' | 'past' | 'invalid'
export type Plan = { placement: Placement; status: PlanStatus; issues: RosterIssue[]; message: string | null }

function classify(issues: RosterIssue[]): PlanStatus {
  const codes = new Set(issues.filter((i) => i.severity === 'error').map((i) => i.code))
  if (codes.has('member_inactive')) return 'inactive'
  if (codes.has('wrong_branch')) return 'wrong_branch'
  if (codes.has('past_date')) return 'past'
  if (codes.has('duplicate')) return 'duplicate'
  if (codes.size > 0) return 'invalid'
  if (warningsOf(issues).length > 0) return 'conflict'
  return 'ok'
}

const asLike = (r: {
  id: string
  shiftDate: string
  kind: 'work' | 'weekly_off'
  status: 'scheduled' | 'cancelled'
  starts: string | null
  ends: string | null
}): ShiftLike & { id: string } => ({
  id: r.id,
  shiftDate: r.shiftDate,
  kind: r.kind,
  status: r.status,
  starts: r.starts ? hhmm(r.starts) : null,
  ends: r.ends ? hhmm(r.ends) : null,
})

/**
 * Evaluate placements against the database and against each other (a batch of
 * placements is checked as if applied in order, so two of them for the same
 * employee can conflict). Read-only: nothing is written.
 */
export async function planPlacements(
  tx: Db,
  tenantId: string,
  branchId: string,
  today: string,
  placements: Placement[],
  opts: { ignoreShiftId?: string } = {},
): Promise<Plan[]> {
  if (placements.length === 0) return []
  const ids = [...new Set(placements.map((p) => p.membershipId))]
  const members = new Map(
    (
      await tx
        .select({ id: memberships.id, status: memberships.status, branchId: memberships.branchId })
        .from(memberships)
        .where(and(eq(memberships.tenantId, tenantId), inArray(memberships.id, ids)))
    ).map((m) => [m.id, m]),
  )

  const dates = placements.map((p) => p.date).sort()
  const existing = await tx
    .select({
      id: shifts.id,
      membershipId: shifts.membershipId,
      shiftDate: shifts.shiftDate,
      kind: shifts.kind,
      status: shifts.status,
      starts: shifts.starts,
      ends: shifts.ends,
    })
    .from(shifts)
    .where(
      and(
        eq(shifts.tenantId, tenantId),
        inArray(shifts.membershipId, ids),
        gte(shifts.shiftDate, addDaysISO(dates[0], -1)),
        lte(shifts.shiftDate, addDaysISO(dates[dates.length - 1], 1)),
        opts.ignoreShiftId ? ne(shifts.id, opts.ignoreShiftId) : undefined,
      ),
    )
  const byMember = new Map<string, ShiftLike[]>()
  for (const r of existing) {
    const list = byMember.get(r.membershipId) ?? []
    list.push(asLike(r))
    byMember.set(r.membershipId, list)
  }

  return placements.map((p) => {
    const member = members.get(p.membershipId)
    if (!member) {
      const issue: RosterIssue = { code: 'member_inactive', severity: 'error', message: 'Employee not found.' }
      return { placement: p, status: 'invalid' as const, issues: [issue], message: issue.message }
    }
    const issues = evaluateCandidate(
      { date: p.date, kind: p.kind, starts: p.starts, ends: p.ends, breakMinutes: p.breakMinutes },
      byMember.get(p.membershipId) ?? [],
      member,
      branchId,
    )
    if (p.date < today) {
      issues.push({ code: 'past_date', severity: 'error', message: 'Past dates are locked — historical shifts cannot be changed.' })
    }
    const status = classify(issues)
    if (status === 'ok') {
      const list = byMember.get(p.membershipId) ?? []
      list.push({ shiftDate: p.date, kind: p.kind, status: 'scheduled', starts: p.starts, ends: p.ends })
      byMember.set(p.membershipId, list)
    }
    return { placement: p, status, issues, message: issues[0]?.message ?? null }
  })
}

/** Rows per insert statement; keeps each under Postgres's bind-parameter limit. */
const INSERT_CHUNK = 500

async function insertPlacements(
  tx: Db,
  actor: Actor,
  branchId: string,
  plans: Plan[],
  overrideReason: string | null,
): Promise<string[]> {
  if (plans.length === 0) return []
  // ~20 bind parameters per row: one statement for every row would pass
  // Postgres's 65,535 limit on a big roster, so insert in chunks.
  const rows: { id: string; membershipId: string; shiftDate: string; starts: string | null }[] = []
  for (let i = 0; i < plans.length; i += INSERT_CHUNK) {
    const chunk = await tx
      .insert(shifts)
      .values(
        plans.slice(i, i + INSERT_CHUNK).map(({ placement: p }) => ({
          tenantId: actor.tenantId,
          branchId,
          membershipId: p.membershipId,
          shiftDate: p.date,
          kind: p.kind,
          status: 'scheduled' as const,
          source: p.source,
          type: p.type,
          starts: p.starts,
          ends: p.ends,
          templateId: p.templateId,
          shiftName: p.shiftName,
          breakMinutes: p.breakMinutes,
          breakPaid: p.breakPaid,
          note: p.note ?? null,
          overrideReason,
          recurringScheduleId: p.recurringScheduleId ?? null,
          createdBy: actor.membershipId,
          updatedBy: actor.membershipId,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: shifts.id, membershipId: shifts.membershipId, shiftDate: shifts.shiftDate, starts: shifts.starts })
    rows.push(...chunk)
  }

  const keyOf = (m: string, d: string, starts: string | null) => `${m}|${d}|${starts ? hhmm(starts) : 'off'}`
  const placementOf = new Map(plans.map((x) => [keyOf(x.placement.membershipId, x.placement.date, x.placement.starts), x.placement]))
  await history(
    tx,
    actor,
    rows.map((r) => {
      const p = placementOf.get(keyOf(r.membershipId, r.shiftDate, r.starts))
      return {
        shiftId: r.id,
        membershipId: r.membershipId,
        branchId,
        shiftDate: r.shiftDate,
        action: 'created',
        after: p ? snapshot(p) : null,
        reason: overrideReason,
      }
    }),
  )
  return rows.map((r) => r.id)
}

function snapshot(p: Placement): Record<string, unknown> {
  return {
    kind: p.kind,
    name: p.shiftName,
    starts: p.starts,
    ends: p.ends,
    break_minutes: p.breakMinutes,
    template_id: p.templateId,
    source: p.source,
  }
}

// ── templates ───────────────────────────────────────────────────────────────

export type TemplateInput = {
  id?: string
  branchId: string | null
  name: string
  type: ShiftCategory
  starts: string
  ends: string
  breakMinutes: number
  breakPaid: boolean
  description?: string | null
  color?: string | null
}

export type TemplateSyncSummary = {
  /** Future generated shifts brought in line with the edited template. */
  updated: number
  /** Ones left as they were because the new times would clash, with why. */
  skipped: { membershipId: string; date: string; message: string }[]
}

/**
 * Generated shifts an edit of this template would refresh: still scheduled, still
 * as generated (source `recurring` - the moment anyone edits one it becomes
 * `manual`, and bulk / copied shifts have their own source), working, and on or
 * after today in the shift's own branch time zone. Past, cancelled and
 * hand-edited shifts are never candidates.
 */
async function templateSyncTargets(tx: Db, tenantId: string, templateId: string) {
  const rows = await tx
    .select({
      id: shifts.id,
      membershipId: shifts.membershipId,
      branchId: shifts.branchId,
      shiftDate: shifts.shiftDate,
      starts: shifts.starts,
      ends: shifts.ends,
      shiftName: shifts.shiftName,
      type: shifts.type,
      breakMinutes: shifts.breakMinutes,
      breakPaid: shifts.breakPaid,
      note: shifts.note,
      recurringScheduleId: shifts.recurringScheduleId,
    })
    .from(shifts)
    .where(
      and(
        eq(shifts.tenantId, tenantId),
        eq(shifts.templateId, templateId),
        eq(shifts.source, 'recurring'),
        eq(shifts.status, 'scheduled'),
        eq(shifts.kind, 'work'),
        // Generous lower bound; the exact "today" is per branch time zone, below.
        gte(shifts.shiftDate, sql`(current_date - 1)`),
      ),
    )
    .orderBy(asc(shifts.shiftDate), asc(shifts.id))
  const todays = new Map<string, string>()
  const out: typeof rows = []
  for (const r of rows) {
    if (!todays.has(r.branchId)) todays.set(r.branchId, todayInZone((await loadBranch(tx, tenantId, r.branchId)).timezone))
    if (r.shiftDate >= todays.get(r.branchId)!) out.push(r)
  }
  return { rows: out, todays }
}

/** How many future generated shifts editing this template would refresh (for the confirm). */
export async function countTemplateSyncTargets(tx: Db, actor: Actor, templateId: string): Promise<number> {
  return (await templateSyncTargets(tx, actor.tenantId, templateId)).rows.length
}

/**
 * Bring the future GENERATED shifts of a template in line with its new
 * name / times / break / type. Updated in place (same ids, so history and any
 * references survive) and recorded in shift_history. A shift whose new times
 * would clash with another of the employee's shifts is left as it was and
 * reported, rather than failing the template save.
 */
async function syncGeneratedShifts(
  tx: Db,
  actor: Actor,
  templateId: string,
  next: { name: string; type: TemplateRow['type']; starts: string; ends: string; breakMinutes: number; breakPaid: boolean },
): Promise<TemplateSyncSummary> {
  const summary: TemplateSyncSummary = { updated: 0, skipped: [] }
  const { rows, todays } = await templateSyncTargets(tx, actor.tenantId, templateId)
  if (rows.length === 0) return summary
  await lockMembers(tx, actor.tenantId, rows.map((r) => r.membershipId))

  for (const r of rows) {
    const same =
      r.shiftName === next.name &&
      r.type === next.type &&
      !!r.starts && hhmm(r.starts) === next.starts &&
      !!r.ends && hhmm(r.ends) === next.ends &&
      r.breakMinutes === next.breakMinutes &&
      r.breakPaid === next.breakPaid
    if (same) continue

    const placement: Placement = {
      membershipId: r.membershipId,
      date: r.shiftDate,
      kind: 'work',
      starts: next.starts,
      ends: next.ends,
      type: next.type,
      templateId,
      shiftName: next.name,
      breakMinutes: next.breakMinutes,
      breakPaid: next.breakPaid,
      note: r.note,
      source: 'recurring',
      recurringScheduleId: r.recurringScheduleId ?? undefined,
    }
    const [plan] = await planPlacements(tx, actor.tenantId, r.branchId, todays.get(r.branchId)!, [placement], { ignoreShiftId: r.id })
    if (plan.status !== 'ok') {
      summary.skipped.push({ membershipId: r.membershipId, date: r.shiftDate, message: plan.message ?? 'Conflict' })
      continue
    }
    await tx
      .update(shifts)
      .set({
        shiftName: next.name,
        type: next.type,
        starts: next.starts,
        ends: next.ends,
        breakMinutes: next.breakMinutes,
        breakPaid: next.breakPaid,
        updatedBy: actor.membershipId,
      })
      .where(eq(shifts.id, r.id))
    await history(tx, actor, [{
      shiftId: r.id,
      membershipId: r.membershipId,
      branchId: r.branchId,
      shiftDate: r.shiftDate,
      action: 'template_synced',
      before: { name: r.shiftName, starts: r.starts, ends: r.ends, break_minutes: r.breakMinutes },
      after: { name: next.name, starts: next.starts, ends: next.ends, break_minutes: next.breakMinutes },
      reason: 'shift template edited',
    }])
    summary.updated++
  }
  return summary
}

export async function saveTemplateCore(tx: Db, actor: Actor, input: TemplateInput): Promise<{ id: string; sync: TemplateSyncSummary | null }> {
  const name = input.name.trim()
  if (!name) throw new RosterError('Give the shift a name.')
  const timeError = validateShiftTimes(input.starts, input.ends, input.breakMinutes)
  if (timeError) throw new RosterError(timeError)
  if (input.branchId) await loadBranch(tx, actor.tenantId, input.branchId)

  const values = {
    branchId: input.branchId,
    name,
    type: input.type,
    starts: input.starts,
    ends: input.ends,
    breakMinutes: input.breakMinutes,
    breakPaid: input.breakPaid,
    description: input.description?.trim() || null,
    color: input.color?.trim() || null,
    updatedBy: actor.membershipId,
  }

  if (input.id) {
    const [before] = await tx
      .select()
      .from(shiftTemplates)
      .where(and(eq(shiftTemplates.id, input.id), eq(shiftTemplates.tenantId, actor.tenantId)))
      .for('update')
      .limit(1)
    if (!before) throw new RosterError('Shift template not found.')
    // A shift snapshots its template, so an edit never rewrites past or hand-edited
    // shifts. It DOES refresh the future shifts that were generated from it and
    // have not been touched since (syncGeneratedShifts), so the pattern the owner
    // edited is what actually appears on the roster.
    await tx.update(shiftTemplates).set(values).where(eq(shiftTemplates.id, input.id))
    await audit(tx, actor, 'roster.template_updated', 'shift_template', input.id,
      { name: before.name, starts: before.starts, ends: before.ends, break_minutes: before.breakMinutes },
      { name, starts: input.starts, ends: input.ends, break_minutes: input.breakMinutes })
    const sync = await syncGeneratedShifts(tx, actor, input.id, {
      name,
      type: input.type,
      starts: input.starts,
      ends: input.ends,
      breakMinutes: input.breakMinutes,
      breakPaid: input.breakPaid,
    })
    return { id: input.id, sync }
  }

  const [row] = await tx
    .insert(shiftTemplates)
    .values({ ...values, tenantId: actor.tenantId, createdBy: actor.membershipId })
    .returning({ id: shiftTemplates.id })
  await audit(tx, actor, 'roster.template_created', 'shift_template', row.id, {}, { name, starts: input.starts, ends: input.ends })
  return { id: row.id, sync: null }
}

export async function setTemplateActiveCore(tx: Db, actor: Actor, id: string, isActive: boolean) {
  const [row] = await tx
    .update(shiftTemplates)
    .set({ isActive, updatedBy: actor.membershipId })
    .where(and(eq(shiftTemplates.id, id), eq(shiftTemplates.tenantId, actor.tenantId)))
    .returning({ id: shiftTemplates.id })
  if (!row) throw new RosterError('Shift template not found.')
  await audit(tx, actor, isActive ? 'roster.template_activated' : 'roster.template_deactivated', 'shift_template', id, {}, { is_active: isActive })
}

type TemplateRow = typeof shiftTemplates.$inferSelect

/** A template usable in `branchId` (tenant-wide, or that branch's own). */
async function loadUsableTemplate(tx: Db, tenantId: string, branchId: string, id: string, requireActive: boolean): Promise<TemplateRow> {
  const [t] = await tx
    .select()
    .from(shiftTemplates)
    .where(and(eq(shiftTemplates.id, id), eq(shiftTemplates.tenantId, tenantId)))
    .limit(1)
  if (!t) throw new RosterError('Shift template not found.')
  if (t.branchId && t.branchId !== branchId) throw new RosterError(`“${t.name}” belongs to another branch.`)
  if (requireActive && !t.isActive) throw new RosterError(`“${t.name}” is inactive.`)
  return t
}

function placementFromTemplate(
  t: TemplateRow,
  membershipId: string,
  date: string,
  source: ShiftSource,
  extra: Partial<Placement> = {},
): Placement {
  return {
    membershipId,
    date,
    kind: 'work',
    starts: hhmm(t.starts),
    ends: hhmm(t.ends),
    type: t.type,
    templateId: t.id,
    shiftName: t.name,
    breakMinutes: t.breakMinutes,
    breakPaid: t.breakPaid,
    source,
    ...extra,
  }
}

const weeklyOffPlacement = (membershipId: string, date: string, source: ShiftSource, extra: Partial<Placement> = {}): Placement => ({
  membershipId,
  date,
  kind: 'weekly_off',
  starts: null,
  ends: null,
  type: null,
  templateId: null,
  shiftName: 'Weekly off',
  breakMinutes: 0,
  breakPaid: false,
  source,
  ...extra,
})

// ── a single shift: create / edit / cancel / remove ─────────────────────────

export type SaveShiftInput = {
  id?: string
  membershipId: string
  branchId: string
  date: string
  kind: ShiftKind
  templateId?: string | null
  starts?: string | null
  ends?: string | null
  type?: ShiftCategory | null
  shiftName?: string | null
  breakMinutes?: number
  breakPaid?: boolean
  note?: string | null
  /** Required to save through a warning (overlap, weekly-off day). Recorded on the shift. */
  overrideReason?: string | null
}

export type SaveShiftOutcome =
  | { ok: true; id: string }
  | { ok: false; error: string; needsOverride?: boolean; issues?: RosterIssue[] }

export async function saveShiftCore(tx: Db, actor: Actor, input: SaveShiftInput): Promise<SaveShiftOutcome> {
  if (!isValidDate(input.date)) return { ok: false, error: 'Choose a valid date.' }
  const branch = await loadBranch(tx, actor.tenantId, input.branchId)
  const today = todayInZone(branch.timezone)
  await lockMembers(tx, actor.tenantId, [input.membershipId])

  let before: typeof shifts.$inferSelect | undefined
  if (input.id) {
    ;[before] = await tx
      .select()
      .from(shifts)
      .where(and(eq(shifts.id, input.id), eq(shifts.tenantId, actor.tenantId)))
      .for('update')
      .limit(1)
    if (!before) return { ok: false, error: 'Shift not found.' }
    if (before.branchId !== input.branchId) return { ok: false, error: 'That shift belongs to another branch.' }
    if (before.status === 'cancelled') return { ok: false, error: 'A cancelled shift cannot be edited.' }
    if (before.shiftDate < today) return { ok: false, error: 'Past shifts are locked — historical shifts cannot be changed.' }
  }

  let placement: Placement
  if (input.kind === 'weekly_off') {
    placement = weeklyOffPlacement(input.membershipId, input.date, 'manual', { note: input.note ?? null })
  } else {
    const starts = input.starts ?? null
    const ends = input.ends ?? null
    const template = input.templateId ? await loadUsableTemplate(tx, actor.tenantId, input.branchId, input.templateId, !before || before.templateId !== input.templateId) : null
    const s = starts ?? (template ? hhmm(template.starts) : null)
    const e = ends ?? (template ? hhmm(template.ends) : null)
    if (!s || !e) return { ok: false, error: 'Choose a shift template or enter start and end times.' }
    const custom = !template || s !== hhmm(template.starts) || e !== hhmm(template.ends)
    placement = {
      membershipId: input.membershipId,
      date: input.date,
      kind: 'work',
      starts: s,
      ends: e,
      type: input.type ?? template?.type ?? inferShiftType(s),
      templateId: template?.id ?? null,
      shiftName: template ? (custom ? `${template.name} (custom)` : template.name) : input.shiftName?.trim() || 'Custom shift',
      breakMinutes: input.breakMinutes ?? template?.breakMinutes ?? 0,
      breakPaid: input.breakPaid ?? template?.breakPaid ?? false,
      note: input.note ?? null,
      source: 'manual',
    }
  }

  const [plan] = await planPlacements(tx, actor.tenantId, input.branchId, today, [placement], { ignoreShiftId: input.id })
  if (hasError(plan.issues)) return { ok: false, error: plan.issues.find((i) => i.severity === 'error')!.message, issues: plan.issues }
  const reason = input.overrideReason?.trim() || null
  if (warningsOf(plan.issues).length > 0 && !reason) {
    return { ok: false, error: warningsOf(plan.issues)[0].message, needsOverride: true, issues: plan.issues }
  }

  if (!before) {
    const [id] = await insertPlacements(tx, actor, input.branchId, [plan], reason)
    if (!id) return { ok: false, error: 'That shift already exists.' }
    return { ok: true, id }
  }

  const p = plan.placement
  // Moving a generated shift to another date: the pattern still owns the
  // original date, so leave a cancelled placeholder there (generation sees it
  // and does not recreate the shift) and release the schedule id from the moved
  // row, which would otherwise collide with uq_shifts_recurring_date. The
  // placeholder is only a guard, not a real cancellation: its note marks it
  // (movedPlaceholderNote) so the roster does not draw it as "Cancelled".
  const movedGenerated = Boolean(before.recurringScheduleId) && before.shiftDate !== p.date
  await tx
    .update(shifts)
    .set({
      ...(movedGenerated ? { recurringScheduleId: null } : {}),
      membershipId: p.membershipId,
      shiftDate: p.date,
      kind: p.kind,
      type: p.type,
      starts: p.starts,
      ends: p.ends,
      templateId: p.templateId,
      shiftName: p.shiftName,
      breakMinutes: p.breakMinutes,
      breakPaid: p.breakPaid,
      note: p.note ?? null,
      overrideReason: reason,
      // An edit to a generated shift detaches it from the pattern for that date
      // (the schedule id stays so generation never recreates it).
      source: before.source === 'recurring' ? 'manual' : before.source,
      updatedBy: actor.membershipId,
    })
    .where(eq(shifts.id, before.id))
  if (movedGenerated) {
    await tx.insert(shifts).values({
      tenantId: actor.tenantId,
      branchId: before.branchId,
      membershipId: before.membershipId,
      shiftDate: before.shiftDate,
      kind: before.kind,
      status: 'cancelled' as const,
      source: 'recurring' as const,
      type: before.type,
      starts: before.starts,
      ends: before.ends,
      templateId: before.templateId,
      shiftName: before.shiftName,
      breakMinutes: before.breakMinutes,
      breakPaid: before.breakPaid,
      recurringScheduleId: before.recurringScheduleId,
      note: movedPlaceholderNote(p.date),
      cancelledAt: new Date(),
      cancelledBy: actor.membershipId,
      createdBy: actor.membershipId,
      updatedBy: actor.membershipId,
    })
  }
  await history(tx, actor, [{
    shiftId: before.id,
    membershipId: p.membershipId,
    branchId: input.branchId,
    shiftDate: p.date,
    action: before.source === 'recurring' ? 'overridden' : 'updated',
    before: { kind: before.kind, name: before.shiftName, starts: before.starts, ends: before.ends, date: before.shiftDate, member: before.membershipId },
    after: { ...snapshot(p), member: p.membershipId },
    reason,
  }])
  return { ok: true, id: before.id }
}

async function loadEditableShift(tx: Db, actor: Actor, id: string) {
  const [row] = await tx
    .select()
    .from(shifts)
    .where(and(eq(shifts.id, id), eq(shifts.tenantId, actor.tenantId)))
    .for('update')
    .limit(1)
  if (!row) throw new RosterError('Shift not found.')
  const branch = await loadBranch(tx, actor.tenantId, row.branchId)
  if (row.shiftDate < todayInZone(branch.timezone)) {
    throw new RosterError('Past shifts are locked — historical shifts cannot be changed.')
  }
  return row
}

/** Keep the shift on the roster, muted, with its history. */
export async function cancelShiftCore(tx: Db, actor: Actor, id: string, reason?: string | null) {
  const row = await loadEditableShift(tx, actor, id)
  if (row.status === 'cancelled') return
  await tx
    .update(shifts)
    .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: actor.membershipId, updatedBy: actor.membershipId })
    .where(eq(shifts.id, id))
  await history(tx, actor, [{
    shiftId: id, membershipId: row.membershipId, branchId: row.branchId, shiftDate: row.shiftDate,
    action: 'cancelled', before: { status: 'scheduled' }, after: { status: 'cancelled' }, reason: reason?.trim() || null,
  }])
}

/**
 * Remove a shift. A shift generated from a recurring pattern is cancelled
 * instead of deleted: the cancelled row is what stops generation recreating it.
 */
export async function removeShiftCore(tx: Db, actor: Actor, id: string, reason?: string | null): Promise<'deleted' | 'cancelled'> {
  const row = await loadEditableShift(tx, actor, id)
  if (row.recurringScheduleId) {
    await cancelShiftCore(tx, actor, id, reason)
    return 'cancelled'
  }
  await tx.delete(shifts).where(eq(shifts.id, id))
  await history(tx, actor, [{
    shiftId: id, membershipId: row.membershipId, branchId: row.branchId, shiftDate: row.shiftDate,
    action: 'deleted', before: { kind: row.kind, name: row.shiftName, starts: row.starts, ends: row.ends }, reason: reason?.trim() || null,
  }])
  return 'deleted'
}

// ── recurring weekly schedules ──────────────────────────────────────────────

export type RecurringDayInput = { weekday: number; kind: 'shift' | 'off'; templateId?: string | null }
export type RecurringInput = {
  id?: string
  membershipId: string
  branchId: string
  effectiveFrom: string
  effectiveTo?: string | null
  days: RecurringDayInput[]
  note?: string | null
}

export type GenerationSummary = {
  created: number
  skippedExisting: number
  skippedPaused: number
  conflicts: { membershipId: string; date: string; message: string }[]
}

/**
 * Create or edit an employee's weekly pattern, then bring the next weeks in
 * line. Editing never rewrites history: only FUTURE generated shifts that an
 * admin has not touched are replaced; overridden, cancelled and past dates stay.
 */
export async function saveRecurringCore(tx: Db, actor: Actor, input: RecurringInput): Promise<{ id: string; summary: GenerationSummary }> {
  if (!isValidDate(input.effectiveFrom) || (input.effectiveTo && !isValidDate(input.effectiveTo))) throw new RosterError('Enter valid dates.')
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) throw new RosterError('The end date cannot be before the start date.')

  const weekdays = new Set<number>()
  for (const d of input.days) {
    if (!Number.isInteger(d.weekday) || d.weekday < 1 || d.weekday > 7) throw new RosterError('Invalid weekday.')
    if (weekdays.has(d.weekday)) throw new RosterError('Each weekday can only be set once.')
    weekdays.add(d.weekday)
    if (d.kind === 'shift' && !d.templateId) throw new RosterError('Choose a shift for every working day.')
  }
  if (input.days.length === 0) throw new RosterError('Set at least one day of the week.')

  const branch = await loadBranch(tx, actor.tenantId, input.branchId)
  const today = todayInZone(branch.timezone)
  await lockMembers(tx, actor.tenantId, [input.membershipId])

  const [member] = await tx
    .select({ id: memberships.id, status: memberships.status, branchId: memberships.branchId })
    .from(memberships)
    .where(and(eq(memberships.id, input.membershipId), eq(memberships.tenantId, actor.tenantId)))
    .limit(1)
  if (!member) throw new RosterError('Employee not found.')
  if (member.status !== 'active') throw new RosterError('This employee is not active.')
  if (member.branchId && member.branchId !== input.branchId) throw new RosterError('This employee belongs to another branch.')

  for (const d of input.days) {
    if (d.kind === 'shift') await loadUsableTemplate(tx, actor.tenantId, input.branchId, d.templateId!, true)
  }

  // Two live patterns for one employee must never cover the same dates.
  const others = await tx
    .select({ id: recurringSchedules.id, from: recurringSchedules.effectiveFrom, to: recurringSchedules.effectiveTo })
    .from(recurringSchedules)
    .where(
      and(
        eq(recurringSchedules.tenantId, actor.tenantId),
        eq(recurringSchedules.membershipId, input.membershipId),
        eq(recurringSchedules.status, 'active'),
        input.id ? ne(recurringSchedules.id, input.id) : undefined,
      ),
    )
  const mine = { from: input.effectiveFrom, to: input.effectiveTo ?? null }
  if (others.some((o) => dateRangesIntersect(mine, { from: o.from, to: o.to }))) {
    throw new RosterError('This employee already has an active recurring schedule covering those dates. End or edit it first.')
  }

  let scheduleId = input.id
  // Which untouched generated rows the edit invalidates: everything, a filter, or nothing.
  let staleGenerated: 'all' | SQL | null = null
  if (scheduleId) {
    const [cur] = await tx
      .select({
        id: recurringSchedules.id,
        branchId: recurringSchedules.branchId,
        membershipId: recurringSchedules.membershipId,
        status: recurringSchedules.status,
        effectiveFrom: recurringSchedules.effectiveFrom,
        effectiveTo: recurringSchedules.effectiveTo,
      })
      .from(recurringSchedules)
      .where(and(eq(recurringSchedules.id, scheduleId), eq(recurringSchedules.tenantId, actor.tenantId)))
      .for('update')
      .limit(1)
    if (!cur) throw new RosterError('Recurring schedule not found.')
    if (cur.status === 'ended') throw new RosterError('An ended schedule cannot be edited — create a new one.')

    // What actually changes decides which generated rows are replaced. Rows whose
    // weekday setting is identical, and dates still inside the range, are left
    // exactly as they are (same ids, same history) rather than deleted and
    // recreated.
    const oldDays = new Map(
      (await tx.select().from(recurringScheduleDays).where(eq(recurringScheduleDays.scheduleId, scheduleId))).map((d) => [d.weekday, d]),
    )
    const newDays = new Map(input.days.map((d) => [d.weekday, d]))
    const changedWeekdays: number[] = []
    for (let wd = 1; wd <= 7; wd++) {
      const o = oldDays.get(wd)
      const n = newDays.get(wd)
      const same = !o && !n ? true : !!o && !!n && o.kind === n.kind && (o.templateId ?? null) === (n.kind === 'shift' ? n.templateId ?? null : null)
      if (!same) changedWeekdays.push(wd)
    }
    // A different employee or branch changes every generated row.
    const replaceAll = cur.membershipId !== input.membershipId || cur.branchId !== input.branchId
    const only: SQL[] = []
    if (changedWeekdays.length) {
      only.push(sql`extract(isodow from ${shifts.shiftDate})::int in (${sql.join(changedWeekdays.map((w) => sql`${w}`), sql`, `)})`)
    }
    if (input.effectiveFrom > cur.effectiveFrom) only.push(lt(shifts.shiftDate, input.effectiveFrom))
    if (input.effectiveTo && (!cur.effectiveTo || input.effectiveTo < cur.effectiveTo)) only.push(gt(shifts.shiftDate, input.effectiveTo))
    staleGenerated = replaceAll ? 'all' : only.length ? or(...only)! : null
    await tx
      .update(recurringSchedules)
      .set({
        branchId: input.branchId,
        membershipId: input.membershipId,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
        note: input.note?.trim() || null,
        updatedBy: actor.membershipId,
      })
      .where(eq(recurringSchedules.id, scheduleId))
    await tx.delete(recurringScheduleDays).where(eq(recurringScheduleDays.scheduleId, scheduleId))
    if (staleGenerated) {
      await removeUntouchedGenerated(tx, actor, scheduleId, today, 'pattern_changed', staleGenerated === 'all' ? undefined : staleGenerated)
    }
  } else {
    const [row] = await tx
      .insert(recurringSchedules)
      .values({
        tenantId: actor.tenantId,
        branchId: input.branchId,
        membershipId: input.membershipId,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
        note: input.note?.trim() || null,
        createdBy: actor.membershipId,
        updatedBy: actor.membershipId,
      })
      .returning({ id: recurringSchedules.id })
    scheduleId = row.id
  }

  await tx.insert(recurringScheduleDays).values(
    input.days.map((d) => ({
      tenantId: actor.tenantId,
      scheduleId: scheduleId!,
      weekday: d.weekday,
      kind: d.kind,
      templateId: d.kind === 'shift' ? d.templateId! : null,
    })),
  )
  await audit(tx, actor, input.id ? 'roster.recurring_updated' : 'roster.recurring_created', 'recurring_schedule', scheduleId, {},
    { membership_id: input.membershipId, effective_from: input.effectiveFrom, effective_to: input.effectiveTo ?? null, days: input.days.length })

  const summary = await generateRecurringCore(tx, actor, {
    from: today,
    to: addDaysISO(today, GENERATION_HORIZON_DAYS),
    scheduleId,
  })
  return { id: scheduleId, summary }
}

/**
 * "Assign once, repeats every day": give the employee an open-ended daily
 * pattern of `templateId` from `date` (never earlier than today). An existing
 * live pattern is edited in place, so changing the shift changes it going
 * forward; past days and hand-edited days are left alone.
 */
export async function assignDailyShiftCore(
  tx: Db,
  actor: Actor,
  input: { membershipId: string; branchId: string; date: string; templateId: string },
): Promise<{ id: string; summary: GenerationSummary }> {
  if (!isValidDate(input.date)) throw new RosterError('Enter a valid date.')
  const branch = await loadBranch(tx, actor.tenantId, input.branchId)
  const today = todayInZone(branch.timezone)
  const from = input.date < today ? today : input.date

  const [cur] = await tx
    .select({ id: recurringSchedules.id, from: recurringSchedules.effectiveFrom, branchId: recurringSchedules.branchId })
    .from(recurringSchedules)
    .where(
      and(
        eq(recurringSchedules.tenantId, actor.tenantId),
        eq(recurringSchedules.membershipId, input.membershipId),
        eq(recurringSchedules.status, 'active'),
        or(isNull(recurringSchedules.effectiveTo), gte(recurringSchedules.effectiveTo, today)),
      ),
    )
    .orderBy(desc(recurringSchedules.effectiveFrom))
    .limit(1)

  // Keep the weekdays the employee already has OFF. "Repeat every day" means
  // every day they work, not a decision to take their weekly off away.
  const offDays = new Set(
    cur
      ? (await tx.select({ weekday: recurringScheduleDays.weekday }).from(recurringScheduleDays).where(and(eq(recurringScheduleDays.scheduleId, cur.id), eq(recurringScheduleDays.kind, 'off')))).map((d) => d.weekday)
      : [],
  )
  return saveRecurringCore(tx, actor, {
    id: cur?.id,
    membershipId: input.membershipId,
    // An existing pattern stays in its own branch; the caller's branch only decides a NEW one.
    branchId: cur?.branchId ?? input.branchId,
    effectiveFrom: cur && cur.from < from ? cur.from : from,
    effectiveTo: null,
    days: [1, 2, 3, 4, 5, 6, 7].map((weekday) =>
      offDays.has(weekday)
        ? { weekday, kind: 'off' as const, templateId: null }
        : { weekday, kind: 'shift' as const, templateId: input.templateId },
    ),
  })
}

/** Delete generated shifts nobody has edited or cancelled, from `fromDate` on. */
async function removeUntouchedGenerated(tx: Db, actor: Actor, scheduleId: string, fromDate: string, why: string, only?: SQL) {
  const removed = await tx
    .delete(shifts)
    .where(
      and(
        eq(shifts.tenantId, actor.tenantId),
        eq(shifts.recurringScheduleId, scheduleId),
        eq(shifts.source, 'recurring'),
        eq(shifts.status, 'scheduled'),
        gte(shifts.shiftDate, fromDate),
        only,
      ),
    )
    .returning({ id: shifts.id, membershipId: shifts.membershipId, branchId: shifts.branchId, shiftDate: shifts.shiftDate })
  await history(tx, actor, removed.map((r) => ({
    shiftId: r.id, membershipId: r.membershipId, branchId: r.branchId, shiftDate: r.shiftDate, action: 'removed', reason: why,
  })))
}

export async function setRecurringStatusCore(
  tx: Db,
  actor: Actor,
  id: string,
  action: 'pause' | 'resume' | 'end',
  endDate?: string | null,
): Promise<GenerationSummary | null> {
  const [cur] = await tx
    .select()
    .from(recurringSchedules)
    .where(and(eq(recurringSchedules.id, id), eq(recurringSchedules.tenantId, actor.tenantId)))
    .for('update')
    .limit(1)
  if (!cur) throw new RosterError('Recurring schedule not found.')
  const branch = await loadBranch(tx, actor.tenantId, cur.branchId)
  const today = todayInZone(branch.timezone)
  await lockMembers(tx, actor.tenantId, [cur.membershipId])
  if (cur.status === 'ended') throw new RosterError('This schedule has already ended.')

  if (action === 'pause') {
    await tx.update(recurringSchedules).set({ status: 'paused', updatedBy: actor.membershipId }).where(eq(recurringSchedules.id, id))
    await removeUntouchedGenerated(tx, actor, id, today, 'paused')
    await audit(tx, actor, 'roster.recurring_paused', 'recurring_schedule', id, { status: cur.status }, { status: 'paused' })
    return null
  }
  if (action === 'end') {
    const last = endDate && isValidDate(endDate) ? endDate : today
    if (last < cur.effectiveFrom) throw new RosterError('The end date cannot be before the schedule starts.')
    await tx
      .update(recurringSchedules)
      .set({ status: 'ended', effectiveTo: cur.effectiveTo && cur.effectiveTo < last ? cur.effectiveTo : last, updatedBy: actor.membershipId })
      .where(eq(recurringSchedules.id, id))
    await removeUntouchedGenerated(tx, actor, id, addDaysISO(last, 1), 'ended')
    await audit(tx, actor, 'roster.recurring_ended', 'recurring_schedule', id, { status: cur.status }, { status: 'ended', effective_to: last })
    return null
  }
  // resume — the same overlap rule as creating one
  const others = await tx
    .select({ from: recurringSchedules.effectiveFrom, to: recurringSchedules.effectiveTo })
    .from(recurringSchedules)
    .where(and(
      eq(recurringSchedules.tenantId, actor.tenantId),
      eq(recurringSchedules.membershipId, cur.membershipId),
      eq(recurringSchedules.status, 'active'),
      ne(recurringSchedules.id, id),
    ))
  if (others.some((o) => dateRangesIntersect({ from: cur.effectiveFrom, to: cur.effectiveTo }, o))) {
    throw new RosterError('Another active recurring schedule covers those dates for this employee.')
  }
  await tx.update(recurringSchedules).set({ status: 'active', updatedBy: actor.membershipId }).where(eq(recurringSchedules.id, id))
  await audit(tx, actor, 'roster.recurring_resumed', 'recurring_schedule', id, { status: cur.status }, { status: 'active' })
  return generateRecurringCore(tx, actor, { from: today, to: addDaysISO(today, GENERATION_HORIZON_DAYS), scheduleId: id })
}

/**
 * Materialise recurring patterns into dated shifts for [from, to].
 *
 * Idempotent: a date that already has a row for the schedule — generated,
 * overridden or cancelled — is never touched again (that row, and the unique
 * index behind it, IS the record). Manual assignments always win: a day on
 * which the employee already has any live shift or weekly off is skipped, never
 * overwritten. Past dates are never generated, so history cannot change.
 *
 * There is no background worker: this runs on demand (viewing the roster,
 * saving a schedule), looking at most GENERATION_HORIZON_DAYS ahead.
 */
export async function generateRecurringCore(
  tx: Db,
  actor: Actor,
  opts: { from: string; to: string; branchId?: string; membershipId?: string; scheduleId?: string },
): Promise<GenerationSummary> {
  const summary: GenerationSummary = { created: 0, skippedExisting: 0, skippedPaused: 0, conflicts: [] }
  const rangeError = validateDateRange(opts.from, opts.to)
  if (rangeError) return summary

  const schedules = await tx
    .select()
    .from(recurringSchedules)
    .where(
      and(
        eq(recurringSchedules.tenantId, actor.tenantId),
        eq(recurringSchedules.status, 'active'),
        lte(recurringSchedules.effectiveFrom, opts.to),
        or(isNull(recurringSchedules.effectiveTo), gte(recurringSchedules.effectiveTo, opts.from)),
        opts.branchId ? eq(recurringSchedules.branchId, opts.branchId) : undefined,
        opts.membershipId ? eq(recurringSchedules.membershipId, opts.membershipId) : undefined,
        opts.scheduleId ? eq(recurringSchedules.id, opts.scheduleId) : undefined,
      ),
    )
  if (schedules.length === 0) return summary

  await lockMembers(tx, actor.tenantId, schedules.map((s) => s.membershipId))

  const dayRows = await tx
    .select()
    .from(recurringScheduleDays)
    .where(and(eq(recurringScheduleDays.tenantId, actor.tenantId), inArray(recurringScheduleDays.scheduleId, schedules.map((s) => s.id))))
  const templateIds = [...new Set(dayRows.map((d) => d.templateId).filter((x): x is string => !!x))]
  // A template deactivated after the pattern was set still generates: deactivation
  // only stops it being picked for NEW assignments.
  const templates = new Map(
    (templateIds.length
      ? await tx.select().from(shiftTemplates).where(and(eq(shiftTemplates.tenantId, actor.tenantId), inArray(shiftTemplates.id, templateIds)))
      : []
    ).map((t) => [t.id, t]),
  )

  const branchIds = [...new Set(schedules.map((s) => s.branchId))]
  const todays = new Map<string, string>()
  for (const b of branchIds) todays.set(b, todayInZone((await loadBranch(tx, actor.tenantId, b)).timezone))

  const already = new Set(
    (
      await tx
        .select({ scheduleId: shifts.recurringScheduleId, date: shifts.shiftDate })
        .from(shifts)
        .where(and(eq(shifts.tenantId, actor.tenantId), inArray(shifts.recurringScheduleId, schedules.map((s) => s.id)), gte(shifts.shiftDate, opts.from), lte(shifts.shiftDate, opts.to)))
    ).map((r) => `${r.scheduleId}|${r.date}`),
  )
  const busy = new Set(
    (
      await tx
        .select({ m: shifts.membershipId, date: shifts.shiftDate })
        .from(shifts)
        .where(and(
          eq(shifts.tenantId, actor.tenantId),
          inArray(shifts.membershipId, schedules.map((s) => s.membershipId)),
          eq(shifts.status, 'scheduled'),
          gte(shifts.shiftDate, opts.from),
          lte(shifts.shiftDate, opts.to),
        ))
    ).map((r) => `${r.m}|${r.date}`),
  )

  for (const sch of schedules) {
    const today = todays.get(sch.branchId)!
    const start = [opts.from, sch.effectiveFrom, today].sort().pop()!
    const end = [opts.to, sch.effectiveTo ?? opts.to].sort()[0]
    if (start > end) continue
    const byDay = new Map(dayRows.filter((d) => d.scheduleId === sch.id).map((d) => [d.weekday, d]))
    const placements: Placement[] = []
    for (const date of datesInRange(start, end)) {
      const cfg = byDay.get(isoWeekday(date))
      if (!cfg) continue
      if (already.has(`${sch.id}|${date}`)) continue
      if (busy.has(`${sch.membershipId}|${date}`)) {
        summary.skippedExisting++
        continue
      }
      const extra = { recurringScheduleId: sch.id }
      if (cfg.kind === 'off') placements.push(weeklyOffPlacement(sch.membershipId, date, 'recurring', extra))
      else {
        const t = templates.get(cfg.templateId!)
        if (t) placements.push(placementFromTemplate(t, sch.membershipId, date, 'recurring', extra))
      }
    }
    const plans = await planPlacements(tx, actor.tenantId, sch.branchId, today, placements)
    const ok = plans.filter((p) => p.status === 'ok')
    for (const p of plans) {
      if (p.status !== 'ok') summary.conflicts.push({ membershipId: p.placement.membershipId, date: p.placement.date, message: p.message ?? 'Conflict' })
    }
    const created = await insertPlacements(tx, actor, sch.branchId, ok, null)
    summary.created += created.length
    for (const p of ok) busy.add(`${p.placement.membershipId}|${p.placement.date}`)
  }
  return summary
}

export type BatchSummary = {
  created: number
  skipped: number
  conflicts: number
  details: { membershipId: string; date: string; status: PlanStatus; message: string | null }[]
}

function summarise(plans: Plan[], created: number): BatchSummary {
  return {
    created,
    skipped: plans.filter((p) => p.status !== 'ok' && p.status !== 'conflict').length,
    conflicts: plans.filter((p) => p.status === 'conflict').length,
    details: plans.filter((p) => p.status !== 'ok').map((p) => ({
      membershipId: p.placement.membershipId, date: p.placement.date, status: p.status, message: p.message,
    })),
  }
}

// ── bulk assignment ─────────────────────────────────────────────────────────

export type BulkInput = {
  branchId: string
  membershipIds: string[]
  from: string
  to: string
  /** ISO weekdays to include (1 = Monday … 7 = Sunday). */
  weekdays: number[]
  /** A template id, or 'off' for Weekly Off. */
  templateId: string | 'off'
}

async function planBulk(tx: Db, actor: Actor, input: BulkInput) {
  const rangeError = validateDateRange(input.from, input.to)
  if (rangeError) throw new RosterError(rangeError)
  if (input.membershipIds.length === 0) throw new RosterError('Select at least one employee.')
  if (input.membershipIds.length > 200) throw new RosterError('Select 200 employees or fewer.')
  if (input.weekdays.length === 0 || input.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new RosterError('Choose at least one weekday.')
  const branch = await loadBranch(tx, actor.tenantId, input.branchId)
  const today = todayInZone(branch.timezone)
  const template = input.templateId === 'off' ? null : await loadUsableTemplate(tx, actor.tenantId, input.branchId, input.templateId, true)

  const ids = [...new Set(input.membershipIds)]
  await lockMembers(tx, actor.tenantId, ids)
  const days = datesInRange(input.from, input.to).filter((d) => input.weekdays.includes(isoWeekday(d)))
  const placements: Placement[] = []
  for (const m of ids) {
    for (const d of days) {
      placements.push(template ? placementFromTemplate(template, m, d, 'bulk') : weeklyOffPlacement(m, d, 'bulk'))
    }
  }
  return { plans: await planPlacements(tx, actor.tenantId, input.branchId, today, placements) }
}

export async function previewBulkCore(tx: Db, actor: Actor, input: BulkInput): Promise<BatchSummary & { total: number }> {
  const { plans } = await planBulk(tx, actor, input)
  return { ...summarise(plans, plans.filter((p) => p.status === 'ok').length), total: plans.length }
}

export async function applyBulkCore(tx: Db, actor: Actor, input: BulkInput): Promise<BatchSummary> {
  const { plans } = await planBulk(tx, actor, input)
  const created = await insertPlacements(tx, actor, input.branchId, plans.filter((p) => p.status === 'ok'), null)
  const summary = summarise(plans, created.length)
  await audit(tx, actor, 'roster.bulk_assigned', 'roster', null, {}, {
    branch_id: input.branchId, employees: input.membershipIds.length, from: input.from, to: input.to,
    template: input.templateId, created: summary.created, skipped: summary.skipped, conflicts: summary.conflicts,
  })
  return summary
}
