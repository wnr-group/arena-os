/**
 * The Overview's operational counts follow the member's branch, against a real
 * database. The context is built by hand (no session): getOperationalOverview
 * only needs the user, tenant, role and branch, and runs through withUser() so
 * RLS is genuine.
 *
 *   npx tsx --import ./scripts/server-only-hook.mjs scripts/test-dashboard-branch.ts
 */
import { Client } from 'pg'
import { loadEnv } from './env'

let pass = 0
let fail = 0
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${cond ? '' : `  (got: ${JSON.stringify(got)})`}`)
  if (cond) pass++
  else fail++
}

async function main() {
  loadEnv()
  const { getOperationalOverview } = await import('../lib/dashboard/overview')
  type Ctx = Parameters<typeof getOperationalOverview>[0]

  const owner = new Client({ connectionString: process.env.DATABASE_URL_OWNER })
  await owner.connect()
  const q = <T extends object = Record<string, unknown>>(s: string, p: unknown[] = []) => owner.query<T>(s, p as never[])
  const tag = Date.now().toString(36)

  const tenantId = (await q<{ id: string }>(`insert into tenants (slug,name,status,timezone) values ($1,$1,'active','Asia/Kolkata') returning id`, [`dashbr-${tag}`])).rows[0].id
  try {
    const mkBranch = async (name: string, primary: boolean) =>
      (await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary,status) values ($1,$2,$3,'active') returning id`, [tenantId, name, primary])).rows[0].id
    const A = await mkBranch('A', true)
    const B = await mkBranch('B', false)
    const userId = (await q<{ id: string }>(`insert into users (email,password_hash,full_name) values ($1,'x','m') returning id`, [`m-${tag}@dashbr.test`])).rows[0].id
    const membershipId = (await q<{ id: string }>(`insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,null,'manager','active','m') returning id`, [tenantId, userId])).rows[0].id

    let n = 0
    const booking = async (branch: string, status: string) =>
      (
        await q<{ id: string }>(
          `insert into bookings (tenant_id,branch_id,booking_number,status,checked_in_at) values ($1,$2,$3,$4::booking_status,$5) returning id`,
          [tenantId, branch, `D-${tag}-${n++}`, status, status === 'checked_in' ? new Date() : null],
        )
      ).rows[0].id
    // branch A: 2 live sessions + 1 deposit review; branch B: 1 live session
    await booking(A, 'checked_in')
    await booking(A, 'checked_in')
    await booking(B, 'checked_in')
    const dep = await booking(A, 'confirmed')
    await q(`update bookings set deposit_review_required=true where id=$1`, [dep])
    await q(`insert into tasks (tenant_id,branch_id,title,status,due_date) values ($1,$2,'a','open',current_date - 3), ($1,$3,'b','open',current_date - 3), ($1,null,'c','open',current_date - 3)`, [tenantId, A, B])

    const base = {
      user: { id: userId },
      tenant: { id: tenantId, timezone: 'Asia/Kolkata', industry: 'gaming_cafe', currency: 'INR', name: 'x', slug: 'x', status: 'active' },
      role: 'manager',
      membershipId,
    }
    const ctx = (branchId: string | null) => ({ ...base, branchId }) as unknown as Ctx
    const attn = (o: Awaited<ReturnType<typeof getOperationalOverview>>, key: string) => o.attention.find((a) => a.key === key)?.count ?? 0

    const all = await getOperationalOverview(ctx(null), [])
    const a = await getOperationalOverview(ctx(A), [])
    const b = await getOperationalOverview(ctx(B), [])
    check('no branch (whole tenant): 3 live sessions', all.liveCount === 3, all.liveCount)
    check('branch A: only its 2 live sessions', a.liveCount === 2, a.liveCount)
    check('branch B: only its 1 live session', b.liveCount === 1, b.liveCount)
    check('deposit reviews follow the branch (tenant 1, A 1, B 0)', attn(all, 'deposit') === 1 && attn(a, 'deposit') === 1 && attn(b, 'deposit') === 0, [attn(all, 'deposit'), attn(a, 'deposit'), attn(b, 'deposit')])
    check('overdue tasks: the branch\'s own plus tenant-wide ones (tenant 3, A 2, B 2)', attn(all, 'tasks') === 3 && attn(a, 'tasks') === 2 && attn(b, 'tasks') === 2, [attn(all, 'tasks'), attn(a, 'tasks'), attn(b, 'tasks')])
    check('the live list is branch-scoped too', a.live.length === 2 && b.live.length === 1)
  } finally {
    await q(`delete from tenants where id=$1`, [tenantId]).catch((e) => console.log('cleanup:', e.message))
    await q(`delete from users where email like $1`, [`%-${tag}@dashbr.test`]).catch(() => {})
    await owner.end()
  }
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
