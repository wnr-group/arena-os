/**
 * Migration 0189's duplicate resolution (section 4b), exercised for real.
 *
 * Before 0189, public.shifts had no uniqueness, so a database can hold the same
 * employee / date / start / end twice and `create unique index uq_shifts_member_slot`
 * would fail. The migration resolves them first: it keeps the oldest row, cancels
 * the later identical ones (never deletes) and records each in shift_history, and
 * it refuses to guess when the duplicates span two branches.
 *
 * The test runs the migration's own block (the text between the `>>> dedupe` and
 * `<<< dedupe` markers) inside a transaction that is ALWAYS rolled back, after
 * dropping the index so duplicates can be created. Nothing persists.
 *
 *   npx tsx scripts/test-migration-0189-dedupe.ts
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Client } from 'pg'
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
  const sqlText = readFileSync(resolve(process.cwd(), 'db/migrations/0189_roster_shift_management.sql'), 'utf8')
  const m = sqlText.match(/-- >>> dedupe\r?\n([\s\S]*?)-- <<< dedupe/)
  if (!m) throw new Error('could not find the dedupe block in migration 0189')
  const block = m[1]

  const db = new Client({ connectionString: process.env.DATABASE_URL_OWNER })
  await db.connect()
  const q = <T extends object>(text: string, params: unknown[] = []) => db.query<T>(text, params)
  const tag = Date.now().toString(36)

  try {
    await q('begin')
    // The index (applied by 0189) is what stops us creating duplicates; drop it
    // inside this transaction only. Rolled back at the end.
    await q('drop index if exists public.uq_shifts_member_slot')

    const tenantId = (await q<{ id: string }>(`insert into tenants (slug,name,status) values ($1,$1,'active') returning id`, [`dedupe-${tag}`])).rows[0].id
    const b1 = (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [tenantId])).rows[0].id
    const b2 = (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary) values ($1,'Second',false) returning id`, [tenantId])).rows[0].id
    const member = async (n: string) => {
      const u = (await q<{ id: string }>(`insert into users (email,password_hash) values ($1,'x') returning id`, [`${n}-${tag}@dedupe.test`])).rows[0].id
      return (await q<{ id: string }>(`insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,$3,'cashier','active',$4) returning id`, [tenantId, u, b1, n])).rows[0].id
    }
    const ann = await member('ann')
    const ben = await member('ben')
    const cy = await member('cy')

    let t = 0
    const shift = async (membershipId: string, branchId: string, date: string, starts: string, ends: string) =>
      (
        await q<{ id: string }>(
          `insert into shifts (tenant_id,branch_id,membership_id,shift_date,kind,status,type,starts,ends,shift_name,source,created_at)
           values ($1,$2,$3,$4,'work','scheduled','morning',$5,$6,'Morning','manual', now() + ($7 || ' seconds')::interval) returning id`,
          [tenantId, branchId, membershipId, date, starts, ends, String(++t)],
        )
      ).rows[0].id
    const status = async (id: string) => (await q<{ status: string; cancelled_at: Date | null }>(`select status, cancelled_at from shifts where id=$1`, [id])).rows[0]

    // ann: the same slot three times in one branch; a different time and day stay.
    const a1 = await shift(ann, b1, '2031-03-03', '09:00', '17:00')
    const a2 = await shift(ann, b1, '2031-03-03', '09:00', '17:00')
    const a3 = await shift(ann, b1, '2031-03-03', '09:00', '17:00')
    const aOtherTime = await shift(ann, b1, '2031-03-03', '18:00', '22:00')
    const aOtherDay = await shift(ann, b1, '2031-03-04', '09:00', '17:00')
    // ben: no duplicates at all.
    const bOnly = await shift(ben, b1, '2031-03-03', '09:00', '17:00')
    // cy: identical slot in TWO branches — must not be resolved automatically.
    await shift(cy, b1, '2031-03-05', '09:00', '17:00')
    const c2 = await shift(cy, b2, '2031-03-05', '09:00', '17:00')

    // 1. cross-branch duplicates stop the migration, and change nothing.
    await q('savepoint s1')
    let refused = ''
    try {
      await q(block)
    } catch (e) {
      refused = e instanceof Error ? e.message : String(e)
    }
    await q('rollback to savepoint s1')
    check('identical slots in different branches stop the migration', /different branches/.test(refused), refused)
    check('…and nothing was cancelled by the refused run', (await status(a2)).status === 'scheduled' && (await status(a3)).status === 'scheduled')

    // 2. once those are settled by hand, the rest resolve.
    await q(`update shifts set status = 'cancelled', cancelled_at = now() where id = $1`, [c2])
    await q(block)
    check('the oldest duplicate is kept', (await status(a1)).status === 'scheduled')
    check('later identical rows are cancelled, not deleted', (await status(a2)).status === 'cancelled' && (await status(a3)).status === 'cancelled')
    check('…with a cancelled_at', (await status(a2)).cancelled_at !== null)
    check('a different time on the same day is untouched', (await status(aOtherTime)).status === 'scheduled')
    check('the same time on another day is untouched', (await status(aOtherDay)).status === 'scheduled')
    check('an employee without duplicates is untouched', (await status(bOnly)).status === 'scheduled')
    const total = (await q<{ n: number }>(`select count(*)::int n from shifts where tenant_id=$1`, [tenantId])).rows[0].n
    check('no row was deleted', total === 8, total)
    const hist = (await q<{ shift_id: string; action: string }>(`select shift_id, action from shift_history where tenant_id=$1 and action='deduplicated'`, [tenantId])).rows
    check('each cancelled row has a shift_history entry', hist.length === 2 && hist.some((h) => h.shift_id === a2) && hist.some((h) => h.shift_id === a3), hist)

    // 3. idempotent, and the unique index can then be built.
    await q(block)
    const hist2 = (await q<{ n: number }>(`select count(*)::int n from shift_history where tenant_id=$1 and action='deduplicated'`, [tenantId])).rows[0].n
    check('running it again finds nothing and records nothing more', hist2 === 2, hist2)
    let indexOk = true
    try {
      await q(`create unique index uq_shifts_member_slot on public.shifts (membership_id, shift_date, starts, ends) where kind = 'work' and status = 'scheduled'`)
    } catch {
      indexOk = false
    }
    check('uq_shifts_member_slot can be created once the duplicates are resolved', indexOk)
  } finally {
    await q('rollback').catch(() => {})
    await db.end()
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
