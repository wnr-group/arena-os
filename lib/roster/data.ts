import 'server-only'
import { and, asc, desc, eq, gte, isNull, lte, or } from 'drizzle-orm'
import { withUser } from '@/db'
import {
  branches,
  memberships,
  recurringScheduleDays,
  recurringSchedules,
  shiftHistory,
  shiftTemplates,
  shifts,
} from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { addDaysISO, findOverlappingShiftIds, hhmm, isMovedPlaceholder } from './rules'
import { generateRecurringCore, GENERATION_HORIZON_DAYS, loadBranch } from './service'
import { todayInZone } from '@/lib/booking/time'

export type BoardMember = { id: string; name: string; email: string | null; role: string; branchId: string | null }
export type BoardShift = {
  id: string
  membershipId: string
  shiftDate: string
  kind: 'work' | 'weekly_off'
  status: 'scheduled' | 'cancelled'
  source: 'manual' | 'recurring' | 'copy' | 'bulk'
  type: 'morning' | 'evening' | 'night' | null
  name: string | null
  starts: string | null
  ends: string | null
  breakMinutes: number
  templateId: string | null
  note: string | null
  overrideReason: string | null
  recurringScheduleId: string | null
  conflict: boolean
}
export type BoardTemplate = {
  id: string
  branchId: string | null
  name: string
  type: 'morning' | 'evening' | 'night'
  starts: string
  ends: string
  breakMinutes: number
  breakPaid: boolean
  description: string | null
  color: string | null
  isActive: boolean
}
export type BoardRecurring = {
  id: string
  membershipId: string
  branchId: string
  effectiveFrom: string
  effectiveTo: string | null
  status: 'active' | 'paused' | 'ended'
  note: string | null
  days: { weekday: number; kind: 'shift' | 'off'; templateId: string | null }[]
}
export type BoardMetrics = {
  totalEmployees: number
  assignedShifts: number
  unassignedEmployees: number
  weeklyOff: number
  conflicts: number
}
export type RosterBoard = {
  branch: { id: string; name: string; timezone: string }
  branches: { id: string; name: string }[]
  members: BoardMember[]
  shifts: BoardShift[]
  templates: BoardTemplate[]
  recurring: BoardRecurring[]
  metrics: BoardMetrics
}

/**
 * Everything the roster screens draw for one branch and date range, read in a
 * single transaction. Recurring patterns are materialised first (idempotent,
 * future dates only) so an upcoming week is populated the moment it is viewed.
 * Metrics come from the rows read here — nothing is stored or hardcoded.
 */
export async function getRosterBoard(
  ctx: ActiveContext,
  branchId: string,
  from: string,
  to: string,
): Promise<RosterBoard | null> {
  const actor = { tenantId: ctx.tenant.id, membershipId: ctx.membershipId }
  return withUser(ctx.user.id, async (tx) => {
    let branch
    try {
      branch = await loadBranch(tx, ctx.tenant.id, branchId)
    } catch {
      return null
    }
    const today = todayInZone(branch.timezone)

    if (isManager(ctx.role) && to >= today) {
      await generateRecurringCore(tx, actor, {
        from: from > today ? from : today,
        to: to < addDaysISO(today, GENERATION_HORIZON_DAYS) ? to : addDaysISO(today, GENERATION_HORIZON_DAYS),
        branchId,
      })
    }

    const branchList = await tx
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(and(eq(branches.tenantId, ctx.tenant.id), eq(branches.status, 'active')))
      .orderBy(desc(branches.isPrimary), asc(branches.name))

    const memberRows = await tx
      .select({
        id: memberships.id,
        fullName: memberships.fullName,
        email: memberships.email,
        role: memberships.role,
        branchId: memberships.branchId,
      })
      .from(memberships)
      .where(
        and(
          eq(memberships.tenantId, ctx.tenant.id),
          eq(memberships.status, 'active'),
          or(isNull(memberships.branchId), eq(memberships.branchId, branchId)),
        ),
      )
      .orderBy(asc(memberships.role), asc(memberships.fullName))
    const members: BoardMember[] = memberRows.map((m) => ({
      id: m.id,
      name: m.fullName || m.email || 'Unnamed',
      email: m.email,
      role: m.role,
      branchId: m.branchId,
    }))

    const shiftRows = await tx
      .select()
      .from(shifts)
      .where(
        and(
          eq(shifts.tenantId, ctx.tenant.id),
          eq(shifts.branchId, branchId),
          gte(shifts.shiftDate, from),
          lte(shifts.shiftDate, to),
          // A non-manager sees only their own schedule.
          isManager(ctx.role) ? undefined : eq(shifts.membershipId, ctx.membershipId),
        ),
      )
      .orderBy(asc(shifts.shiftDate), asc(shifts.starts))
    // The overlap check needs the day before and after the range for overnight shifts.
    const edge = await tx
      .select({ id: shifts.id, membershipId: shifts.membershipId, shiftDate: shifts.shiftDate, kind: shifts.kind, status: shifts.status, starts: shifts.starts, ends: shifts.ends })
      .from(shifts)
      .where(
        and(
          eq(shifts.tenantId, ctx.tenant.id),
          eq(shifts.branchId, branchId),
          gte(shifts.shiftDate, addDaysISO(from, -1)),
          lte(shifts.shiftDate, addDaysISO(to, 1)),
        ),
      )
    const overlapping = findOverlappingShiftIds(
      edge.map((s) => ({ ...s, starts: s.starts ? hhmm(s.starts) : null, ends: s.ends ? hhmm(s.ends) : null })),
    )

    // A moved generated shift leaves a cancelled guard row on its old date; it is
    // bookkeeping, not something the roster should show as a cancelled shift.
    const boardShifts: BoardShift[] = shiftRows.filter((s) => !isMovedPlaceholder(s)).map((s) => ({
      id: s.id,
      membershipId: s.membershipId,
      shiftDate: s.shiftDate,
      kind: s.kind,
      status: s.status,
      source: s.source,
      type: s.type,
      name: s.shiftName,
      starts: s.starts ? hhmm(s.starts) : null,
      ends: s.ends ? hhmm(s.ends) : null,
      breakMinutes: s.breakMinutes,
      templateId: s.templateId,
      note: s.note,
      overrideReason: s.overrideReason,
      recurringScheduleId: s.recurringScheduleId,
      conflict: overlapping.has(s.id),
    }))

    const manager = isManager(ctx.role)
    const templates: BoardTemplate[] = manager
      ? (
          await tx
            .select()
            .from(shiftTemplates)
            .where(and(eq(shiftTemplates.tenantId, ctx.tenant.id), or(isNull(shiftTemplates.branchId), eq(shiftTemplates.branchId, branchId))))
            .orderBy(desc(shiftTemplates.isActive), asc(shiftTemplates.starts), asc(shiftTemplates.name))
        ).map((t) => ({
          id: t.id,
          branchId: t.branchId,
          name: t.name,
          type: t.type,
          starts: hhmm(t.starts),
          ends: hhmm(t.ends),
          breakMinutes: t.breakMinutes,
          breakPaid: t.breakPaid,
          description: t.description,
          color: t.color,
          isActive: t.isActive,
        }))
      : []

    let recurring: BoardRecurring[] = []
    if (manager) {
      const schedules = await tx
        .select()
        .from(recurringSchedules)
        .where(and(eq(recurringSchedules.tenantId, ctx.tenant.id), eq(recurringSchedules.branchId, branchId)))
        .orderBy(asc(recurringSchedules.effectiveFrom))
      const days = await tx
        .select()
        .from(recurringScheduleDays)
        .where(eq(recurringScheduleDays.tenantId, ctx.tenant.id))
      recurring = schedules.map((s) => ({
        id: s.id,
        membershipId: s.membershipId,
        branchId: s.branchId,
        effectiveFrom: s.effectiveFrom,
        effectiveTo: s.effectiveTo,
        status: s.status,
        note: s.note,
        days: days
          .filter((d) => d.scheduleId === s.id)
          .map((d) => ({ weekday: d.weekday, kind: d.kind, templateId: d.templateId })),
      }))
    }

    const scheduled = boardShifts.filter((s) => s.status === 'scheduled')
    const visibleMembers = manager ? members : members.filter((m) => m.id === ctx.membershipId)
    const withRow = new Set(scheduled.map((s) => s.membershipId))
    const metrics: BoardMetrics = {
      totalEmployees: visibleMembers.length,
      assignedShifts: scheduled.filter((s) => s.kind === 'work').length,
      unassignedEmployees: visibleMembers.filter((m) => !withRow.has(m.id)).length,
      weeklyOff: scheduled.filter((s) => s.kind === 'weekly_off').length,
      conflicts: boardShifts.filter((s) => s.conflict && s.status === 'scheduled').length,
    }

    return {
      branch: { id: branch.id, name: branch.name, timezone: branch.timezone },
      branches: branchList,
      members: visibleMembers,
      shifts: boardShifts,
      templates,
      recurring,
      metrics,
    }
  })
}

export type HistoryEntry = {
  id: string
  action: string
  reason: string | null
  actor: string | null
  createdAt: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

/** The change trail of one shift, newest first (managers only — the caller checks). */
export function listShiftHistory(ctx: ActiveContext, shiftId: string): Promise<HistoryEntry[]> {
  return withUser(ctx.user.id, async (tx) => {
    const rows = await tx
      .select({
        id: shiftHistory.id,
        action: shiftHistory.action,
        reason: shiftHistory.reason,
        actor: memberships.fullName,
        createdAt: shiftHistory.createdAt,
        before: shiftHistory.before,
        after: shiftHistory.after,
      })
      .from(shiftHistory)
      .leftJoin(memberships, eq(memberships.id, shiftHistory.actorMembershipId))
      .where(and(eq(shiftHistory.tenantId, ctx.tenant.id), eq(shiftHistory.shiftId, shiftId)))
      .orderBy(desc(shiftHistory.createdAt))
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
  })
}
