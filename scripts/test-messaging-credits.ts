/**
 * Exercises the messaging credit foundation (M42 #1) against a real database.
 *
 *   npx tsx scripts/test-messaging-credits.ts
 *
 * Works at the SQL boundary the app depends on: the owner connection runs the
 * messaging_* functions (reserve / release / credit), and a second connection
 * as `arena_app` — the role a hand-crafted request meets — proves a business
 * can read only its own rows and can never write credits or the platform switch.
 */
import { Client, Pool } from 'pg'
import { randomUUID } from 'node:crypto'
import { loadEnv } from './env'

let passed = 0
let failed = 0
function check(label: string, cond: boolean, detail?: string) {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}${!cond && detail ? `  → ${detail}` : ''}`)
  if (cond) passed++
  else failed++
}

async function main() {
  loadEnv()
  const tag = Date.now().toString(36)
  const ownerUrl = process.env.DATABASE_URL_OWNER
  const appUrl = process.env.DATABASE_URL
  if (!ownerUrl || !appUrl) throw new Error('DATABASE_URL_OWNER and DATABASE_URL must be set')

  const owner = new Client({ connectionString: ownerUrl })
  await owner.connect()
  const pool = new Pool({ connectionString: ownerUrl, max: 25 })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are asserted on, not consumed
  const q = <T extends Record<string, any> = Record<string, any>>(sql: string, p: unknown[] = []) =>
    owner.query<T>(sql, p)

  /** Run `fn` as `arena_app` acting as `userId`, in a transaction that is always rolled back. */
  async function asApp<T>(userId: string, fn: (c: Client) => Promise<T>): Promise<T> {
    const c = new Client({ connectionString: appUrl })
    await c.connect()
    try {
      await c.query('begin')
      await c.query(`select set_config('app.user_id', $1, true)`, [userId])
      return await fn(c)
    } finally {
      await c.query('rollback').catch(() => {})
      await c.end()
    }
  }
  /** True when the statement is refused (permission / RLS / constraint), false when it ran. */
  async function refused(userId: string, sql: string, params: unknown[] = []): Promise<boolean> {
    return asApp(userId, async (c) => {
      try {
        const r = await c.query(sql, params)
        // An UPDATE hidden by RLS "succeeds" with 0 rows — that is a refusal too.
        return (r.rowCount ?? 0) === 0 && /^\s*(update|delete)/i.test(sql)
      } catch {
        return true
      }
    })
  }

  async function makeTenant(label: string) {
    const slug = `msg-${label}-${tag}`
    const t = await q<{ id: string }>(
      `insert into tenants (slug, name, status) values ($1,$2,'active') returning id`,
      [slug, slug],
    )
    const tenantId = t.rows[0].id
    const branchId = (
      await q<{ id: string }>(`insert into branches (tenant_id,name,is_primary) values ($1,'Main',true) returning id`, [tenantId])
    ).rows[0].id
    async function member(role: string) {
      const u = await q<{ id: string }>(
        `insert into users (email, password_hash) values ($1,'x') returning id`,
        [`${role}-${label}-${tag}@msg.test`],
      )
      await q(
        `insert into memberships (tenant_id,user_id,branch_id,role,status,full_name) values ($1,$2,$3,$4,'active',$5)`,
        [tenantId, u.rows[0].id, branchId, role, role],
      )
      return u.rows[0].id
    }
    return { tenantId, branchId, ownerId: await member('owner'), cashierId: await member('cashier') }
  }

  const admin = (await q<{ id: string }>(`insert into users (email,password_hash,is_platform_admin) values ($1,'x',true) returning id`, [`pa-${tag}@msg.test`])).rows[0].id
  const A = await makeTenant('a')
  const B = await makeTenant('b')

  async function newMessage(tenantId: string, bookingId: string | null = null, event = 'confirmed', channel = 'whatsapp') {
    return (
      await q<{ id: string }>(
        `insert into message_log (tenant_id, booking_id, event, channel) values ($1,$2,$3,$4) returning id`,
        [tenantId, bookingId, event, channel],
      )
    ).rows[0].id
  }
  const credit = (tenantId: string, kind: string, credits: number, rupees: number | null, note: string | null, key: string | null) =>
    q<{ r_ok: boolean; r_reason: string; r_replayed: boolean; r_balance: number }>(
      `select * from messaging_credit($1,$2,$3,$4,$5,'pa@msg.test',$6,$7)`,
      [tenantId, kind, credits, rupees, admin, note, key],
    ).then((r) => r.rows[0])
  const balanceOf = async (tenantId: string) =>
    (await q<{ credit_balance: number }>(`select credit_balance from messaging_settings where tenant_id=$1`, [tenantId])).rows[0].credit_balance

  // ── defaults ───────────────────────────────────────────────────────────────
  const d = (await q<Record<string, unknown>>(`select * from messaging_settings where tenant_id=$1`, [A.tenantId])).rows[0]
  check('new tenant gets a settings row: disabled, zero credits, threshold 100',
    !!d && d.platform_enabled === false && d.owner_enabled === false && d.credit_balance === 0 && d.low_balance_threshold === 100)

  // ── reserve refuses until enabled + funded ─────────────────────────────────
  const m0 = await newMessage(A.tenantId)
  let r = (await q(`select * from messaging_reserve($1,$2,1)`, [A.tenantId, m0])).rows[0]
  check('reserve refused while messaging is disabled', r.r_ok === false && r.r_reason === 'disabled')
  await q(`update messaging_settings set platform_enabled = true, owner_enabled = true where tenant_id=$1`, [A.tenantId])
  r = (await q(`select * from messaging_reserve($1,$2,1)`, [A.tenantId, m0])).rows[0]
  check('reserve refused with zero credits', r.r_ok === false && r.r_reason === 'insufficient')

  // ── top-up: idempotent; correction: reason + never below zero ──────────────
  const key = randomUUID()
  const t1 = await credit(A.tenantId, 'top_up', 10, 500, 'first', key)
  const t2 = await credit(A.tenantId, 'top_up', 10, 500, 'first', key)
  check('top-up adds credits', t1.r_ok && t1.r_balance === 10)
  check('double-submitted top-up (same key) adds credits once', t2.r_replayed === true && (await balanceOf(A.tenantId)) === 10)
  const below = await credit(A.tenantId, 'adjustment', -11, null, 'oops', randomUUID())
  check('a correction cannot take the balance below zero', below.r_ok === false && below.r_reason === 'below_zero' && (await balanceOf(A.tenantId)) === 10)
  const noReason = await credit(A.tenantId, 'adjustment', -1, null, '  ', randomUUID())
  check('a correction needs a reason', noReason.r_ok === false && noReason.r_reason === 'invalid')
  const okAdj = await credit(A.tenantId, 'adjustment', -4, null, 'duplicate top-up', randomUUID())
  check('a valid correction applies', okAdj.r_ok && okAdj.r_balance === 6)
  await credit(A.tenantId, 'adjustment', 4, null, 'undo', randomUUID())
  check('top-up needs rupees received', (await credit(A.tenantId, 'top_up', 5, null, null, randomUUID())).r_reason === 'invalid')

  // ── concurrency: 50 reserves against a balance of 10 succeed exactly 10 times
  const C = await makeTenant('c')
  await q(`update messaging_settings set platform_enabled = true, owner_enabled = true where tenant_id=$1`, [C.tenantId])
  await credit(C.tenantId, 'top_up', 10, 100, null, randomUUID())
  const msgs: string[] = []
  for (let i = 0; i < 50; i++) msgs.push(await newMessage(C.tenantId))
  const results = await Promise.all(
    msgs.map((m) =>
      pool.query<{ r_ok: boolean }>(`select * from messaging_reserve($1,$2,1)`, [C.tenantId, m]).then((x) => x.rows[0].r_ok),
    ),
  )
  const wins = results.filter(Boolean).length
  const bal = await balanceOf(C.tenantId)
  check('50 concurrent reserves against a balance of 10 succeed exactly 10 times', wins === 10, `wins=${wins}`)
  check('balance ends at exactly 0, never negative', bal === 0, `balance=${bal}`)
  const sum = (await q<{ s: number }>(`select coalesce(sum(credits),0)::int as s from messaging_credit_ledger where tenant_id=$1`, [C.tenantId])).rows[0].s
  check('ledger sums to the balance', sum === bal, `sum=${sum}`)

  // ── a retry never double charges ───────────────────────────────────────────
  const D = await makeTenant('d')
  await q(`update messaging_settings set platform_enabled = true, owner_enabled = true where tenant_id=$1`, [D.tenantId])
  await credit(D.tenantId, 'top_up', 10, 100, null, randomUUID())
  const dm = await newMessage(D.tenantId)
  const first = (await q(`select * from messaging_reserve($1,$2,2)`, [D.tenantId, dm])).rows[0]
  const again = (await q(`select * from messaging_reserve($1,$2,2)`, [D.tenantId, dm])).rows[0]
  check('retrying a reserve for the same message charges once',
    first.r_ok && again.r_ok && again.r_reason === 'already_reserved' && first.r_ledger_id === again.r_ledger_id && (await balanceOf(D.tenantId)) === 8)

  // ── release twice returns the credits once ─────────────────────────────────
  const rel1 = (await q(`select * from messaging_release($1,'failed')`, [first.r_ledger_id])).rows[0]
  const rel2 = (await q(`select * from messaging_release($1,'failed')`, [first.r_ledger_id])).rows[0]
  check('release returns the credits', rel1.r_released === true && rel1.r_credits === 2 && (await balanceOf(D.tenantId)) === 10)
  check('releasing the same reservation twice returns credits once', rel2.r_released === false && (await balanceOf(D.tenantId)) === 10)
  const raced = await Promise.all(
    Array.from({ length: 10 }, () => pool.query(`select * from messaging_release($1)`, [first.r_ledger_id]).then((x) => x.rows[0].r_released)),
  )
  check('concurrent releases of one reserve never release again', raced.every((x) => x === false) && (await balanceOf(D.tenantId)) === 10)

  // ── disabling stops sending immediately, keeps credits ─────────────────────
  await q(`update messaging_settings set platform_enabled = false where tenant_id=$1`, [D.tenantId])
  const dm2 = await newMessage(D.tenantId)
  const off = (await q(`select * from messaging_reserve($1,$2,1)`, [D.tenantId, dm2])).rows[0]
  check('disabled business cannot reserve; credits are kept', off.r_ok === false && off.r_reason === 'disabled' && (await balanceOf(D.tenantId)) === 10)

  // ── idempotency key: booking + event + channel ─────────────────────────────
  const bk = (await q<{ id: string }>(
    `insert into bookings (tenant_id,branch_id,booking_number,status,source,subtotal,total) values ($1,$2,$3,'confirmed','online',1,1) returning id`,
    [A.tenantId, A.branchId, `BK-MSG-${tag}`],
  )).rows[0].id
  await newMessage(A.tenantId, bk, 'confirmed', 'whatsapp')
  const dup = await newMessage(A.tenantId, bk, 'confirmed', 'whatsapp').then(() => false, () => true)
  check('a second message for the same booking + event + channel is refused', dup)
  const other = await newMessage(A.tenantId, bk, 'cancelled', 'whatsapp').then(() => true, () => false)
  check('a different event for the same booking is allowed', other)

  // ── append-only ledger ─────────────────────────────────────────────────────
  const edit = await q(`update messaging_credit_ledger set credits = 999 where tenant_id=$1`, [A.tenantId]).then(() => false, () => true)
  check('the ledger refuses edits, even from the owner role', edit)

  // ── arena_app: reads own rows only, can never write credits ────────────────
  await credit(B.tenantId, 'top_up', 7, 70, null, randomUUID())
  await newMessage(B.tenantId)
  const own = await asApp(A.ownerId, async (c) => ({
    settings: (await c.query(`select tenant_id from messaging_settings`)).rows,
    ledger: (await c.query(`select distinct tenant_id from messaging_credit_ledger`)).rows,
    log: (await c.query(`select distinct tenant_id from message_log`)).rows,
    balance: (await c.query(`select messaging_balance($1) as b`, [A.tenantId])).rows[0].b,
    other: (await c.query(`select messaging_balance($1) as b`, [B.tenantId])).rows[0].b,
  }))
  check('owner reads only its own settings', own.settings.length === 1 && own.settings[0].tenant_id === A.tenantId)
  check('owner reads only its own ledger and log',
    own.ledger.every((x) => x.tenant_id === A.tenantId) && own.log.every((x) => x.tenant_id === A.tenantId))
  check("owner cannot read another business's balance", Number(own.other) === 0 && Number(own.balance) > 0)
  const cashierSees = await asApp(A.cashierId, async (c) => (await c.query(`select 1 from messaging_settings`)).rowCount)
  check('a cashier reads no messaging rows', cashierSees === 0)

  check('arena_app cannot write credit_balance', await refused(A.ownerId, `update messaging_settings set credit_balance = 1000000 where tenant_id=$1`, [A.tenantId]))
  check('arena_app cannot write platform_enabled', await refused(A.ownerId, `update messaging_settings set platform_enabled = true where tenant_id=$1`, [A.tenantId]))
  check('arena_app cannot insert a settings row', await refused(A.ownerId, `insert into messaging_settings (tenant_id, credit_balance) values (gen_random_uuid(), 5)`))
  check('arena_app cannot insert a ledger row', await refused(A.ownerId, `insert into messaging_credit_ledger (tenant_id,kind,credits,rupees_received,balance_after,actor_kind,actor_user_id) values ($1,'top_up',99,0,99,'platform_admin',$2)`, [A.tenantId, A.ownerId]))
  check('arena_app cannot edit or delete the ledger', (await refused(A.ownerId, `update messaging_credit_ledger set credits = 1`)) && (await refused(A.ownerId, `delete from messaging_credit_ledger`)))
  check('arena_app cannot write the message log', (await refused(A.ownerId, `insert into message_log (tenant_id,event,channel,status,credits_charged) values ($1,'confirmed','sms','sent',0)`, [A.tenantId])) && (await refused(A.ownerId, `update message_log set status='sent'`)))
  check('arena_app cannot call reserve / release / credit',
    (await refused(A.ownerId, `select * from messaging_reserve($1,$2,1)`, [A.tenantId, m0])) &&
    (await refused(A.ownerId, `select * from messaging_release($1)`, [first.r_ledger_id])) &&
    (await refused(A.ownerId, `select * from messaging_credit($1,'top_up',99,0,$2,'x',null,null)`, [A.tenantId, A.ownerId])))

  const toggled = await asApp(A.ownerId, async (c) => {
    const u = await c.query(`update messaging_settings set owner_enabled = false, low_balance_threshold = 50 where tenant_id=$1`, [A.tenantId])
    return u.rowCount
  })
  check('owner CAN switch its own messaging off and set the threshold', toggled === 1)
  const cashierToggle = await asApp(A.cashierId, async (c) => (await c.query(`update messaging_settings set owner_enabled = true where tenant_id=$1`, [A.tenantId])).rowCount)
  check('a cashier cannot change the switch', cashierToggle === 0)
  const crossTenant = await asApp(A.ownerId, async (c) => (await c.query(`update messaging_settings set owner_enabled = true where tenant_id=$1`, [B.tenantId])).rowCount)
  check("an owner cannot change another business's switch", crossTenant === 0)

  // ── migration is additive ──────────────────────────────────────────────────
  const orphan = await q<{ n: number }>(`select count(*)::int as n from tenants t where not exists (select 1 from messaging_settings s where s.tenant_id=t.id)`)
  check('every tenant (including pre-existing ones) has a settings row', orphan.rows[0].n === 0)

  // ── cleanup (tenants cascade to their messaging rows) ──────────────────────
  for (const t of [A, B, C, D]) await q(`delete from tenants where id=$1`, [t.tenantId]).catch((e) => console.log('cleanup:', e.message))
  await q(`delete from users where email like $1`, [`%-${tag}@msg.test`]).catch(() => {})

  await pool.end()
  await owner.end()
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
