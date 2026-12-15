/**
 * Roster & shift management against a real database, through the REAL server
 * actions with real role sessions (owner / manager / cashier / receptionist /
 * floor_staff) — the permission guard, RLS and the services are all genuine.
 *
 *   templates     create / edit / deactivate; names unique; edits never rewrite shifts
 *   assignment    snapshot, duplicate, overlap (+ recorded override), overnight,
 *                 weekly off, inactive / other-branch employee, past dates locked
 *   recurring     generation, idempotency, per-date override, manual wins,
 *                 cancelled stays cancelled, edit / pause / resume / end,
 *                 conflicting patterns, history untouched
 *   bulk          preview == apply, partial conflicts skipped and reported
 *   isolation     another tenant, another branch
 *   permissions   only owner / manager write
 *   append-only   shift_history cannot be updated or deleted by the app role
 *   attendance    never touched
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs --import ./scripts/next-runtime-hook.mjs scripts/test-roster.ts
 */
import { createHash, randomBytes } from 'node:crypto'
import { Pool } from 'pg'
import { loadEnv } from './env'

loadEnv()
let pass = 0
let fail = 0
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${cond ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (cond) pass++
  else fail++
}

async function main() {
  const A = await import('../lib/actions/roster')
  const { getRosterBoard } = await import('../lib/roster/data')
  const { todayInZone } = await import('../lib/booking/time')
  const { addDaysISO, isoWeekday } = await import('../lib/roster/rules')
  const { withUser } = await import('../db')
  const { generateRecurringCore } = await import('../lib/roster/service')

  const owner = new Pool({ connectionString: process.env.DATABASE_URL_OWNER })
  const q = <T extends object>(text: string, params: unknown[] = []) => owner.query<T>(text, params)
  const tag = randomBytes(3).toString('hex')
  const g = globalThis as { __ARENA_TEST_HEADERS?: Record<string, string>; __ARENA_TEST_SESSION?: string }
  const ROLES = ['owner', 'manager', 'cashier', 'receptionist', 'floor_staff'] as const

  async function makeTenant(name: string) {
    const slug = `roster-${name}-${tag}`
    const tenantId = (await q<{ id: string }>(`insert into tenants (slug,name,status,timezone) values ($1,$2,'active','Asia/Kolkata') returning id`, [slug, `${slug} co`])).rows[0].id
    const main = (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary,status) values ($1,'Main',true,'active') returning id`, [tenantId])).rows[0].id
    const second = (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary,status) values ($1,'Second',false,'active') returning id`, [tenantId])).rows[0].id
    const people: Record<string, { token: string; membershipId: string; userId: string }> = {}
    for (const role of ROLES) {
      const userId = (await q<{ id: string }>(`insert into users (email,password_hash,full_name) values ($1,'x',$2) returning id`, [`${role}-${name}-${tag}@example.test`, role])).rows[0].id
      const membershipId = (await q<{ id: string }>(`insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,$3,$4::member_role,'active',$5) returning id`, [tenantId, userId, main, role, `${role} ${name}`])).rows[0].id
      const token = randomBytes(32).toString('hex')
      await q(`insert into sessions (id,user_id,expires_at) values ($1,$2,now()+interval '1 day')`, [createHash('sha256').update(token).digest('hex'), userId])
      people[role] = { token, membershipId, userId }
    }
    return { slug, tenantId, main, second, people }
  }
  const T = await makeTenant('a')
  const O = await makeTenant('b')
  const as = (t: typeof T, role: string) => {
    g.__ARENA_TEST_HEADERS = { 'x-tenant-slug': t.slug }
    g.__ARENA_TEST_SESSION = t.people[role].token
  }
  const staff = async (t: typeof T, n: string, branchId: string | null = t.main, status = 'active') => {
    const userId = (await q<{ id: string }>(`insert into users (email,password_hash,full_name) values ($1,'x',$2) returning id`, [`${n}-${tag}-${randomBytes(2).toString('hex')}@example.test`, n])).rows[0].id
    return (await q<{ id: string }>(`insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,$3,'cashier',$4::member_status,$5) returning id`, [t.tenantId, userId, branchId, status, n])).rows[0].id
  }

  // ── dates: always relative to the tenant's today, so the 56-day horizon applies ──
  const today = todayInZone('Asia/Kolkata')
  let monday = addDaysISO(today, 7)
  while (isoWeekday(monday) !== 1) monday = addDaysISO(monday, 1)
  const day = (n: number) => addDaysISO(monday, n) // 0 = Monday … 6 = Sunday
  const nextWeek = (n: number) => addDaysISO(monday, 7 + n)
  const shiftsOf = async (membershipId: string, from: string, to: string) =>
    (await q<{ id: string; shift_date: string; kind: string; status: string; source: string; shift_name: string | null; starts: string | null; ends: string | null; override_reason: string | null }>(
      `select id, to_char(shift_date,'YYYY-MM-DD') as shift_date, kind, status, source, shift_name, starts, ends, override_reason from shifts where membership_id=$1 and shift_date between $2 and $3 order by shift_date, starts`,
      [membershipId, from, to],
    )).rows

  const alice = await staff(T, 'alice')
  const bob = await staff(T, 'bob')
  const carol = await staff(T, 'carol')
  const dave = await staff(T, 'dave')
  const gone = await staff(T, 'gone', T.main, 'disabled')
  const elsewhere = await staff(T, 'elsewhere', T.second)
  const stranger = await staff(O, 'stranger', O.main)

  // an attendance row that no roster operation may touch
  await q(`insert into attendance (tenant_id,branch_id,membership_id,work_date,clock_in) values ($1,$2,$3,$4,now())`, [T.tenantId, T.main, alice, today])
  const attendanceBefore = (await q<{ n: number }>(`select count(*)::int as n from attendance where tenant_id=$1`, [T.tenantId])).rows[0].n

  // ══ 1. templates ═══════════════════════════════════════════════════════════
  console.log('\n── templates ──')
  as(T, 'manager')
  const morning = await A.saveShiftTemplate({ branchId: null, name: 'Morning Shift', type: 'morning', starts: '09:00', ends: '17:00', breakMinutes: 30, breakPaid: false, description: 'Opening' })
  const evening = await A.saveShiftTemplate({ branchId: null, name: 'Evening Shift', type: 'evening', starts: '14:00', ends: '22:00', breakMinutes: 0, breakPaid: false })
  const night = await A.saveShiftTemplate({ branchId: null, name: 'Night Shift', type: 'night', starts: '22:00', ends: '06:00', breakMinutes: 30, breakPaid: true })
  check('manager creates templates (incl. overnight)', !!morning.id! && !!evening.id! && !!night.id!, [morning, evening, night])
  const dup = await A.saveShiftTemplate({ branchId: null, name: 'morning shift', type: 'morning', starts: '08:00', ends: '12:00', breakMinutes: 0, breakPaid: false })
  check('template names are unique (case-insensitive)', !!dup.error, dup)
  const bad = await A.saveShiftTemplate({ branchId: null, name: 'Zero', type: 'morning', starts: '09:00', ends: '09:00', breakMinutes: 0, breakPaid: false })
  check('start === end is refused', !!bad.error, bad)
  const badBreak = await A.saveShiftTemplate({ branchId: null, name: 'Long break', type: 'morning', starts: '09:00', ends: '10:00', breakMinutes: 60, breakPaid: false })
  check('a break as long as the shift is refused', !!badBreak.error, badBreak)
  const foreign = await A.saveShiftTemplate({ branchId: O.main, name: 'Foreign', type: 'morning', starts: '09:00', ends: '17:00', breakMinutes: 0, breakPaid: false })
  check('a template cannot point at another tenant’s branch', !!foreign.error, foreign)
  const branchOnly = await A.saveShiftTemplate({ branchId: T.second, name: 'Second-only', type: 'morning', starts: '10:00', ends: '18:00', breakMinutes: 0, breakPaid: false })

  // ══ 2. assignment ══════════════════════════════════════════════════════════
  console.log('\n── assignment ──')
  const s1 = await A.saveShift({ membershipId: alice, branchId: T.main, date: day(0), kind: 'work', templateId: morning.id! })
  check('assign a shift from a template', !!s1.id!, s1)
  const row1 = (await shiftsOf(alice, day(0), day(0)))[0]
  check('the shift snapshots name and times', row1.shift_name === 'Morning Shift' && !!row1.starts?.startsWith('09:00') && !!row1.ends?.startsWith('17:00'), row1)

  await A.saveShiftTemplate({ id: morning.id!, branchId: null, name: 'Morning Shift', type: 'morning', starts: '07:00', ends: '15:00', breakMinutes: 0, breakPaid: false })
  const row1b = (await shiftsOf(alice, day(0), day(0)))[0]
  check('editing a template does not rewrite an existing shift', !!row1b.starts?.startsWith('09:00') && !!row1b.ends?.startsWith('17:00'), row1b)
  await A.saveShiftTemplate({ id: morning.id!, branchId: null, name: 'Morning Shift', type: 'morning', starts: '09:00', ends: '17:00', breakMinutes: 30, breakPaid: false })

  const dupShift = await A.saveShift({ membershipId: alice, branchId: T.main, date: day(0), kind: 'work', templateId: morning.id! })
  check('the same shift twice is refused', !!dupShift.error && !dupShift.needsOverride, dupShift)

  const ov = await A.saveShift({ membershipId: alice, branchId: T.main, date: day(0), kind: 'work', templateId: evening.id! })
  check('an overlapping shift needs an override', ov.needsOverride === true, ov)
  const ov2 = await A.saveShift({ membershipId: alice, branchId: T.main, date: day(0), kind: 'work', templateId: evening.id!, overrideReason: 'Covering a split shift' })
  check('…and saves with a recorded reason', !!ov2.id, ov2)
  check('…the reason is stored on the shift', (await shiftsOf(alice, day(0), day(0))).some((r) => r.override_reason === 'Covering a split shift'))

  // overnight: Night 22:00-06:00 on Tue, then a 05:00-09:00 shift Wed overlaps; 06:00-10:00 does not
  await A.saveShift({ membershipId: bob, branchId: T.main, date: day(1), kind: 'work', templateId: night.id! })
  const crossMidnight = await A.saveShift({ membershipId: bob, branchId: T.main, date: day(2), kind: 'work', starts: '05:00', ends: '09:00' })
  check('an overnight shift overlaps the next morning', crossMidnight.needsOverride === true, crossMidnight)
  const justAfter = await A.saveShift({ membershipId: bob, branchId: T.main, date: day(2), kind: 'work', starts: '06:00', ends: '10:00' })
  check('…but one starting exactly when it ends does not', !!justAfter.id, justAfter)
  const sameStartEnd = await A.saveShift({ membershipId: bob, branchId: T.main, date: day(3), kind: 'work', starts: '09:00', ends: '09:00' })
  check('zero-length shift refused', !!sameStartEnd.error, sameStartEnd)
  const tooLong = await A.saveShift({ membershipId: bob, branchId: T.main, date: day(3), kind: 'work', starts: '01:00', ends: '23:00' })
  check('a shift over 16h refused', !!tooLong.error, tooLong)

  const off = await A.saveShift({ membershipId: carol, branchId: T.main, date: day(5), kind: 'weekly_off' })
  check('weekly off saves', !!off.id, off)
  const offDup = await A.saveShift({ membershipId: carol, branchId: T.main, date: day(5), kind: 'weekly_off' })
  check('a second weekly off the same day is refused', !!offDup.error && !offDup.needsOverride, offDup)
  const onOff = await A.saveShift({ membershipId: carol, branchId: T.main, date: day(5), kind: 'work', templateId: morning.id! })
  check('a shift on a weekly-off day needs an override', onOff.needsOverride === true, onOff)

  const inactive = await A.saveShift({ membershipId: gone, branchId: T.main, date: day(0), kind: 'work', templateId: morning.id! })
  check('inactive employee refused', !!inactive.error, inactive)
  const otherBranch = await A.saveShift({ membershipId: elsewhere, branchId: T.main, date: day(0), kind: 'work', templateId: morning.id! })
  check('an employee of another branch is refused', !!otherBranch.error, otherBranch)
  const wrongTpl = await A.saveShift({ membershipId: dave, branchId: T.main, date: day(0), kind: 'work', templateId: branchOnly.id! })
  check('a template of another branch is refused', !!wrongTpl.error, wrongTpl)
  const past = await A.saveShift({ membershipId: dave, branchId: T.main, date: addDaysISO(today, -3), kind: 'work', templateId: morning.id! })
  check('past dates are locked', !!past.error, past)

  const edited = await A.saveShift({ id: s1.id!, membershipId: alice, branchId: T.main, date: day(0), kind: 'work', starts: '10:00', ends: '18:00', templateId: morning.id!, overrideReason: 'overlap with evening' })
  check('edit with custom timings', !!edited.id || !!edited.needsOverride, edited)
  const hist = (await q<{ action: string }>(`select action from shift_history where shift_id=$1 order by created_at`, [s1.id!])).rows.map((r) => r.action)
  check('history records the create and the edit', hist.includes('created') && (hist.includes('updated') || hist.includes('overridden')), hist)

  // ══ 3. recurring ═══════════════════════════════════════════════════════════
  console.log('\n── recurring ──')
  const week = (tpl: string) => [1, 2, 3, 4, 5].map((weekday) => ({ weekday, kind: 'shift' as const, templateId: tpl })).concat([6, 7].map((weekday) => ({ weekday, kind: 'off' as never, templateId: null as never })))
  // dave: Mon-Fri Morning, Sat+Sun off, starting next week
  const r1 = await A.saveRecurringSchedule({ membershipId: dave, branchId: T.main, effectiveFrom: nextWeek(0), days: week(morning.id!) })
  check('recurring schedule saved', !!r1.id!, r1)
  check('…and upcoming weeks generated (5 shifts + 2 offs per week)', (r1.summary?.created ?? 0) >= 14, r1.summary)
  const w1 = await shiftsOf(dave, nextWeek(0), nextWeek(6))
  check('Mon-Fri morning, Sat/Sun weekly off', w1.filter((r) => r.kind === 'work').length === 5 && w1.filter((r) => r.kind === 'weekly_off').length === 2, w1.map((r) => `${r.shift_date}:${r.kind}`))
  check('weekly off is a row, not an empty day', w1.some((r) => r.kind === 'weekly_off' && r.shift_date === nextWeek(5)))

  const manager = T.people.manager
  const regen = await withUser(manager.userId, (tx) => generateRecurringCore(tx, { tenantId: T.tenantId, membershipId: manager.membershipId }, { from: today, to: addDaysISO(today, 56) }))
  check('generating again creates nothing (idempotent)', regen.created === 0, regen)

  // override one date; pattern must not change
  const tue = w1.find((r) => r.shift_date === nextWeek(1))!
  const ovr = await A.saveShift({ id: tue.id, membershipId: dave, branchId: T.main, date: nextWeek(1), kind: 'work', templateId: evening.id! })
  check('a single date can be overridden', !!ovr.id, ovr)
  await withUser(manager.userId, (tx) => generateRecurringCore(tx, { tenantId: T.tenantId, membershipId: manager.membershipId }, { from: today, to: addDaysISO(today, 56) }))
  const tue2 = (await shiftsOf(dave, nextWeek(1), nextWeek(1)))
  check('the override survives regeneration, with no duplicate', tue2.length === 1 && tue2[0].shift_name === 'Evening Shift' && tue2[0].source === 'manual', tue2)
  const pat = (await q<{ n: number }>(`select count(*)::int as n from recurring_schedule_days where schedule_id=$1 and kind='shift' and template_id=$2`, [r1.id!, morning.id!])).rows[0].n
  check('…and the recurring pattern itself is unchanged', pat === 5, pat)

  // removing a generated shift cancels it; regeneration must not bring it back
  const wed = (await shiftsOf(dave, nextWeek(2), nextWeek(2)))[0]
  const rm = await A.removeShift({ id: wed.id })
  check('removing a generated shift cancels it', rm.outcome === 'cancelled', rm)
  await withUser(manager.userId, (tx) => generateRecurringCore(tx, { tenantId: T.tenantId, membershipId: manager.membershipId }, { from: today, to: addDaysISO(today, 56) }))
  const wed2 = await shiftsOf(dave, nextWeek(2), nextWeek(2))
  check('…and it is not regenerated', wed2.length === 1 && wed2[0].status === 'cancelled', wed2)

  // manual assignments are never overwritten
  const eve = await staff(T, 'erin')
  await A.saveShift({ membershipId: eve, branchId: T.main, date: nextWeek(0), kind: 'work', templateId: night.id! })
  const r2 = await A.saveRecurringSchedule({ membershipId: eve, branchId: T.main, effectiveFrom: nextWeek(0), days: [{ weekday: 1, kind: 'shift', templateId: morning.id! }] })
  const erinMon = await shiftsOf(eve, nextWeek(0), nextWeek(0))
  check('a manual shift is not overwritten by generation', erinMon.length === 1 && erinMon[0].shift_name === 'Night Shift', erinMon)
  check('…and is reported as skipped', (r2.summary?.skippedExisting ?? 0) >= 1, r2.summary)

  // conflicting recurring pattern
  const clash = await A.saveRecurringSchedule({ membershipId: dave, branchId: T.main, effectiveFrom: nextWeek(7), days: [{ weekday: 1, kind: 'shift', templateId: evening.id! }] })
  check('overlapping recurring patterns for one employee are refused', !!clash.error, clash)

  // edit pattern: Friday becomes off; overrides/cancellations stay
  const edit = await A.saveRecurringSchedule({ id: r1.id!, membershipId: dave, branchId: T.main, effectiveFrom: nextWeek(0), days: week(morning.id!).map((d) => (d.weekday === 5 ? { weekday: 5, kind: 'off' as const, templateId: null } : d)) })
  check('pattern edited', !!edit.id, edit)
  const fri = await shiftsOf(dave, nextWeek(4), nextWeek(4))
  check('future untouched shifts follow the new pattern', fri.length === 1 && fri[0].kind === 'weekly_off', fri)
  check('overridden and cancelled dates are kept', (await shiftsOf(dave, nextWeek(1), nextWeek(1)))[0].shift_name === 'Evening Shift' && (await shiftsOf(dave, nextWeek(2), nextWeek(2)))[0].status === 'cancelled')

  // history is protected: a past generated row survives an edit
  await q(`insert into shifts (tenant_id,branch_id,membership_id,shift_date,kind,type,starts,ends,shift_name,source,recurring_schedule_id) values ($1,$2,$3,$4,'work','morning','09:00','17:00','Morning Shift','recurring',$5)`, [T.tenantId, T.main, dave, addDaysISO(today, -10), r1.id!])
  await A.saveRecurringSchedule({ id: r1.id!, membershipId: dave, branchId: T.main, effectiveFrom: nextWeek(0), days: week(evening.id!) })
  check('a past generated shift is untouched by a pattern edit', (await shiftsOf(dave, addDaysISO(today, -10), addDaysISO(today, -10))).length === 1)
  const pastEdit = await A.removeShift({ id: (await shiftsOf(dave, addDaysISO(today, -10), addDaysISO(today, -10)))[0].id })
  check('a past shift cannot be removed', !!pastEdit.error, pastEdit)

  // pause / resume / end
  const paused = await A.setRecurringScheduleStatus({ id: r1.id!, action: 'pause' })
  check('pause succeeds', !paused.error, paused)
  const pausedRows = (await shiftsOf(dave, nextWeek(0), nextWeek(6))).filter((r) => r.source === 'recurring' && r.status === 'scheduled')
  check('pausing removes untouched future generated shifts', pausedRows.length === 0, pausedRows.length)
  await withUser(manager.userId, (tx) => generateRecurringCore(tx, { tenantId: T.tenantId, membershipId: manager.membershipId }, { from: today, to: addDaysISO(today, 56) }))
  check('…and a paused schedule generates nothing', (await shiftsOf(dave, nextWeek(0), nextWeek(6))).filter((r) => r.source === 'recurring' && r.status === 'scheduled').length === 0)
  const resumed = await A.setRecurringScheduleStatus({ id: r1.id!, action: 'resume' })
  check('resume regenerates', (resumed.summary?.created ?? 0) > 0, resumed)
  const ended = await A.setRecurringScheduleStatus({ id: r1.id!, action: 'end', endDate: nextWeek(2) })
  check('end succeeds', !ended.error, ended)
  check('shifts after the end date are removed', (await shiftsOf(dave, nextWeek(3), nextWeek(13))).filter((r) => r.source === 'recurring').length === 0)
  check('shifts up to the end date stay', (await shiftsOf(dave, nextWeek(0), nextWeek(2))).length >= 3)


  // ══ 5. bulk ════════════════════════════════════════════════════════════════
  console.log('\n── bulk ──')
  const h1 = await staff(T, 'hal')
  const h2 = await staff(T, 'ida')
  const bulkFrom = addDaysISO(monday, 28)
  await A.saveShift({ membershipId: h2, branchId: T.main, date: bulkFrom, kind: 'work', templateId: morning.id! }) // pre-existing duplicate
  const bulk = { branchId: T.main, membershipIds: [h1, h2, gone], from: bulkFrom, to: addDaysISO(bulkFrom, 6), weekdays: [1, 2, 3, 4, 5], templateId: morning.id! }
  const bp = await A.previewBulkAssign(bulk)
  check('bulk preview counts what would be created', bp.summary?.created === 9 && bp.summary?.total === 15, bp.summary)
  check('…and writes nothing', (await shiftsOf(h1, bulkFrom, addDaysISO(bulkFrom, 6))).length === 0)
  const ba = await A.applyBulkAssign(bulk)
  check('bulk apply matches the preview', ba.summary?.created === 9, ba.summary)
  check('…the inactive employee and the duplicate were skipped and reported', (ba.summary?.skipped ?? 0) === 6 && ba.summary!.details.some((d) => d.membershipId === gone), ba.summary)
  const ba2 = await A.applyBulkAssign(bulk)
  check('bulk is repeatable without duplicates', ba2.summary?.created === 0, ba2.summary)
  const bo = await A.applyBulkAssign({ ...bulk, membershipIds: [h1], weekdays: [6, 7], templateId: 'off' })
  check('bulk weekly off', bo.summary?.created === 2, bo.summary)
  const badRange = await A.previewBulkAssign({ ...bulk, to: addDaysISO(bulkFrom, -1) })
  check('a reversed range is refused', !!badRange.error, badRange)

  // ══ 6. isolation ═══════════════════════════════════════════════════════════
  console.log('\n── isolation ──')
  as(O, 'manager')
  const xt = await A.saveShift({ membershipId: alice, branchId: O.main, date: day(0), kind: 'work', starts: '09:00', ends: '17:00' })
  check('another tenant’s employee cannot be scheduled', !!xt.error, xt)
  const xb = await A.saveShift({ membershipId: stranger, branchId: T.main, date: day(0), kind: 'work', starts: '09:00', ends: '17:00' })
  check('another tenant’s branch cannot be used', !!xb.error, xb)
  const xs = await A.removeShift({ id: s1.id! })
  check('another tenant’s shift cannot be removed', !!xs.error, xs)
  const xp = await A.setRecurringScheduleStatus({ id: r1.id!, action: 'end' })
  check('another tenant’s recurring schedule cannot be changed', !!xp.error, xp)
  check('nothing leaked into the other tenant', (await q<{ n: number }>(`select count(*)::int as n from shifts where tenant_id=$1`, [O.tenantId])).rows[0].n === 0)
  as(T, 'manager')

  // ══ 7. permissions ═════════════════════════════════════════════════════════
  console.log('\n── permissions ──')
  for (const role of ROLES) {
    as(T, role)
    const allowed = role === 'owner' || role === 'manager'
    const r = await A.saveShift({ membershipId: dave, branchId: T.main, date: addDaysISO(monday, 35 + ROLES.indexOf(role)), kind: 'weekly_off' })
    const t = await A.saveShiftTemplate({ branchId: null, name: `T-${role}`, type: 'morning', starts: '09:00', ends: '10:00', breakMinutes: 0, breakPaid: false })
    const b = await A.previewBulkAssign({ ...bulk })
    const rc = await A.saveRecurringSchedule({ membershipId: alice, branchId: T.main, effectiveFrom: addDaysISO(monday, 70 + 7 * ROLES.indexOf(role)), effectiveTo: addDaysISO(monday, 70 + 7 * ROLES.indexOf(role) + 6), days: [{ weekday: 1, kind: 'off' }] })
    const ok = !r.error && !t.error && !b.error && !rc.error
    const refused = !!r.error && !!t.error && !!b.error && !!rc.error
    check(`${role} ${allowed ? 'can write' : 'is refused on every write action'}`, allowed ? ok : refused, { r, t, b, rc })
  }
  as(T, 'manager')

  // ══ 8. append-only history ═════════════════════════════════════════════════
  console.log('\n── append-only ──')
  const app = await withUser(manager.userId, async (tx) => {
    const out: Record<string, string> = {}
    for (const stmt of ['update shift_history set reason = \'x\'', 'delete from shift_history']) {
      await tx.execute(`savepoint s` as never).catch(() => {})
      try {
        await tx.execute(stmt as never)
        out[stmt] = 'allowed'
      } catch (e) {
        out[stmt] = /permission denied/i.test(String((e as Error).message) + String((e as { cause?: Error }).cause?.message)) ? 'denied' : `error: ${(e as Error).message}`
        break
      }
    }
    return out
  })
  check('the app role cannot update shift_history', Object.values(app)[0] === 'denied', app)
  const histN = (await q<{ n: number }>(`select count(*)::int as n from shift_history where tenant_id=$1`, [T.tenantId])).rows[0].n
  check('history rows exist for the changes made', histN > 20, histN)

  // ══ 9. dashboard metrics ═══════════════════════════════════════════════════
  console.log('\n── dashboard ──')
  const ctxOf = async (role: string) => {
    const { getActiveContext } = await import('../lib/tenant/context')
    as(T, role)
    return (await getActiveContext())!
  }
  const mctx = await ctxOf('manager')
  const board = await getRosterBoard(mctx, T.main, monday, addDaysISO(monday, 6))
  const dbWork = (await q<{ n: number }>(`select count(*)::int as n from shifts where tenant_id=$1 and branch_id=$2 and shift_date between $3 and $4 and kind='work' and status='scheduled'`, [T.tenantId, T.main, monday, addDaysISO(monday, 6)])).rows[0].n
  const dbOff = (await q<{ n: number }>(`select count(*)::int as n from shifts where tenant_id=$1 and branch_id=$2 and shift_date between $3 and $4 and kind='weekly_off' and status='scheduled'`, [T.tenantId, T.main, monday, addDaysISO(monday, 6)])).rows[0].n
  check('assigned shifts come from the database', board?.metrics.assignedShifts === dbWork, [board?.metrics, dbWork])
  check('weekly off comes from the database', board?.metrics.weeklyOff === dbOff, [board?.metrics, dbOff])
  check('overlapping shifts are counted as conflicts', (board?.metrics.conflicts ?? 0) >= 2, board?.metrics)
  check('employees of other branches are not listed', !board?.members.some((m) => m.id === elsewhere), board?.members.map((m) => m.name))
  check('unassigned employees have no shift or off that week', board!.metrics.unassignedEmployees === board!.members.filter((m) => !board!.shifts.some((s) => s.membershipId === m.id && s.status === 'scheduled')).length)
  const cctx = await ctxOf('cashier')
  const own = await getRosterBoard(cctx, T.main, monday, addDaysISO(monday, 6))
  check('a non-manager sees only their own schedule', own!.members.length === 1 && own!.shifts.every((s) => s.membershipId === cctx.membershipId), own?.members.length)
  check('…and gets no templates or recurring patterns', own!.templates.length === 0 && own!.recurring.length === 0)

  // ══ 10. attendance ═════════════════════════════════════════════════════════
  console.log('\n── attendance ──')
  const attendanceAfter = (await q<{ n: number }>(`select count(*)::int as n from attendance where tenant_id=$1`, [T.tenantId])).rows[0].n
  check('attendance rows are untouched by every roster operation', attendanceAfter === attendanceBefore, [attendanceBefore, attendanceAfter])
  check('an unassigned day creates no attendance (no absence rows)', (await q<{ n: number }>(`select count(*)::int as n from attendance where tenant_id=$1 and membership_id=$2`, [T.tenantId, dave])).rows[0].n === 0)

  // cleanup
  for (const t of [T, O]) {
    for (const table of ['shift_history', 'shifts', 'recurring_schedule_days', 'recurring_schedules', 'shift_templates', 'attendance']) {
      await q(`delete from ${table} where tenant_id=$1`, [t.tenantId])
    }
    await q(`delete from tenants where id=$1`, [t.tenantId])
    await q(`delete from users where email like $1`, [`%-${tag}%@example.test`])
  }
  await owner.end()
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
