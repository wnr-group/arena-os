import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { loadEnv } from './env'

loadEnv()

/**
 * The "Book a demo" SERVER ACTIONS, called the way the browser calls them, with real session lookups
 * (see scripts/next-runtime-stub.cjs — only cookies / revalidatePath are stubbed, never a guard):
 *
 *   - the visitor action: sign-in gate, validation, optional / partial / skipped survey, rate limit
 *   - every admin action refuses a signed-out visitor and an ordinary (non-admin) account
 *   - the admin happy path: slots → confirm → reschedule → complete, ending with the saved notes
 */
async function main() {
  const { eq, inArray, like } = await import('drizzle-orm')
  const { ownerDb } = await import('../db')
  const { demoBookings, memberships, sessions, users } = await import('../db/schema')
  const { registerAccount } = await import('../lib/actions/signup')
  const { verifyPassword } = await import('../lib/auth/password')
  const { getCurrentUser } = await import('../lib/auth/session')
  const a = await import('../lib/actions/demo-bookings')
  const svc = await import('../lib/demo/service')
  const { addDays, todayInZone } = await import('../lib/booking/time')

  const sha = (t: string) => createHash('sha256').update(t).digest('hex')
  const tag = `demoact-${Date.now().toString(36)}`
  const mk = async (n: string, admin: boolean) => {
    const [u] = await ownerDb.insert(users).values({ email: `${tag}-${n}@example.test`, passwordHash: 'x', fullName: `${tag} ${n}`, isPlatformAdmin: admin }).returning({ id: users.id })
    const token = randomBytes(32).toString('hex')
    await ownerDb.insert(sessions).values({ id: sha(token), userId: u.id, expiresAt: new Date(Date.now() + 3600_000) })
    return { id: u.id, token }
  }
  const as = (who: { token: string } | null) => {
    ;(globalThis as { __ARENA_TEST_SESSION?: string }).__ARENA_TEST_SESSION = who?.token
  }

  const original = await svc.loadSettings()
  let failures = 0
  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn()
      console.log(`  ok   ${name}`)
    } catch (e) {
      failures++
      console.log(`  FAIL ${name}\n       ${(e as Error).message}`)
    }
  }

  const admin = await mk('admin', true)
  const alice = await mk('alice', false)
  const rl = await mk('ratelimit', false)
  const valid = { fullName: 'Arjun Sharma', email: 'Arjun@Example.com', phone: '+91 98765 43210', preferredWindow: '14_16' as const }
  const row = async (ref: string) => (await ownerDb.select().from(demoBookings).where(eq(demoBookings.reference, ref)))[0]

  try {
    console.log('visitor: create a request')
    await check('signed out → asked to sign in, nothing written', async () => {
      as(null)
      const r = await a.createDemoBooking(valid)
      assert.equal(r.needsSignIn, true)
      assert.equal(r.reference, undefined)
    })

    as(alice)
    await check('contact details only (survey skipped) → pending booking, null survey, lower-cased email', async () => {
      const r = await a.createDemoBooking({ ...valid, survey: null })
      assert.match(r.reference ?? '', /^DEMO-/)
      const b = await row(r.reference!)
      assert.equal(b.status, 'pending')
      assert.equal(b.survey, null)
      assert.equal(b.email, 'arjun@example.com')
      assert.equal(b.userId, alice.id)
      assert.equal(b.preferredWindow, '14_16')
    })
    await check('survey omitted entirely → still a valid booking', async () => {
      const r = await a.createDemoBooking(valid)
      assert.ok(r.reference)
    })
    await check('an empty survey object counts as skipped (stored as null)', async () => {
      const r = await a.createDemoBooking({ ...valid, survey: { venueTypes: [], scale: '   ' } })
      assert.equal((await row(r.reference!)).survey, null)
    })
    await check('partial survey keeps only the answers given', async () => {
      const r = await a.createDemoBooking({ ...valid, survey: { problem: 'kitchen_kot', scale: '  two branches  ' } })
      assert.deepEqual((await row(r.reference!)).survey, { problem: 'kitchen_kot', scale: 'two branches' })
    })
    await check('full survey: multi-select venue types are de-duplicated, free text kept', async () => {
      const r = await a.createDemoBooking({
        ...valid,
        interest: 'KDS module',
        survey: { venueTypes: ['restaurant', 'gaming_cafe', 'restaurant'], problem: 'double_booking', currentSystem: 'generic_pos', automateFirst: 'kds_tabs', scale: '12 stations, 2 branches' },
      })
      const b = await row(r.reference!)
      assert.deepEqual(b.survey, { venueTypes: ['restaurant', 'gaming_cafe'], problem: 'double_booking', currentSystem: 'generic_pos', automateFirst: 'kds_tabs', scale: '12 stations, 2 branches' })
      assert.equal(b.interest, 'KDS module')
    })

    console.log('visitor: validation')
    const bad = async (patch: object, match: RegExp) => {
      const r = await a.createDemoBooking({ ...valid, ...patch } as never)
      assert.equal(r.reference, undefined, 'must not create a booking')
      assert.match(r.error ?? '', match)
    }
    await check('name is required', () => bad({ fullName: ' ' }, /name/i))
    await check('email must be valid', () => bad({ email: 'not-an-email' }, /email/i))
    await check('phone must have 10–15 digits', async () => {
      await bad({ phone: '12345' }, /phone/i)
      await bad({ phone: 'call me' }, /phone/i)
      await bad({ phone: '1'.repeat(16) }, /phone/i)
    })
    await check('the contact window must be one of the three', () => bad({ preferredWindow: '9_10' }, /time window/i))
    await check('an unknown survey option is refused', () => bad({ survey: { problem: 'something_else' } }, /./))
    await check('over-long free text is refused', () => bad({ survey: { scale: 'x'.repeat(1001) } }, /./))

    console.log('visitor: rate limit')
    await check('the sixth request within the hour is refused', async () => {
      as(rl)
      for (let i = 0; i < 5; i++) assert.ok((await a.createDemoBooking(valid)).reference, `request ${i + 1}`)
      const r = await a.createDemoBooking(valid)
      assert.equal(r.reference, undefined)
      assert.match(r.error ?? '', /wait/i)
    })

    console.log('account-only signup (Book a demo)')
    as(null)
    const reg = { ownerName: 'Priya Nair', ownerEmail: `${tag}-Reg@Example.test`, ownerPhone: '98765 43210', ownerPassword: 'password123', ownerPasswordConfirm: 'password123' }
    const regRow = async () => (await ownerDb.select().from(users).where(eq(users.email, `${tag}-reg@example.test`)))[0]
    await check('bad input is refused and nothing is created', async () => {
      for (const [patch, match] of [
        [{ ownerName: ' ' }, /full name/i],
        [{ ownerEmail: 'nope' }, /email/i],
        [{ ownerPhone: '12345' }, /10-digit/],
        [{ ownerPhone: '5876543210' }, /10-digit/],
        [{ ownerPassword: 'short', ownerPasswordConfirm: 'short' }, /8 characters/],
        [{ ownerPasswordConfirm: 'different1' }, /do not match/],
      ] as const) {
        const r = await registerAccount({ ...reg, ...patch })
        assert.match(r.error ?? '', match)
        assert.equal(r.ok, undefined)
      }
      assert.equal(await regRow(), undefined)
    })
    await check('a valid signup creates a person only: no workspace, branch or membership', async () => {
      const r = await registerAccount(reg)
      assert.deepEqual([r.ok, r.next, r.error], [true, '/?demo=1', undefined])
      const u = await regRow()
      assert.equal(u.fullName, 'Priya Nair')
      assert.equal(u.phone, '+919876543210', 'spaces dropped, +91 added')
      assert.equal(u.isPlatformAdmin, false)
      assert.ok(await verifyPassword(u.passwordHash, 'password123'), 'password is hashed and verifies')
      assert.equal((await ownerDb.select().from(memberships).where(eq(memberships.userId, u.id))).length, 0)
    })
    await check('it signs them in (a session row exists for the new account)', async () => {
      const u = await regRow()
      assert.equal((await ownerDb.select().from(sessions).where(eq(sessions.userId, u.id))).length, 1)
    })
    await check('the saved mobile reaches the booking form via the current user', async () => {
      const u = await regRow()
      const token = randomBytes(32).toString('hex')
      await ownerDb.insert(sessions).values({ id: sha(token), userId: u.id, expiresAt: new Date(Date.now() + 3600_000) })
      as({ token })
      assert.equal((await getCurrentUser())?.phone, '+919876543210')
      as(null)
    })
    await check('the same email cannot register twice (case-insensitive)', async () => {
      const r = await registerAccount({ ...reg, ownerEmail: `${tag}-REG@example.test`, ownerName: 'Someone Else' })
      assert.match(r.error ?? '', /already exists/i)
      assert.equal(r.field, 'ownerEmail')
      assert.equal((await regRow()).fullName, 'Priya Nair', 'the original account is untouched')
    })

    console.log('admin actions are admin-only')
    const someId = '00000000-0000-4000-8000-000000000000'
    const day = addDays(todayInZone(original.timezone), 3)
    const attempts: [string, () => Promise<{ error?: string }>][] = [
      ['getDemoSlots', () => a.getDemoSlots({ date: day, representativeId: someId })],
      ['scheduleDemo', () => a.scheduleDemo({ bookingId: someId, representativeId: someId, date: day, time: '10:00' })],
      ['assignDemoRepresentative', () => a.assignDemoRepresentative({ bookingId: someId, representativeId: someId })],
      ['closeDemo', () => a.closeDemo({ bookingId: someId, to: 'cancelled' })],
      ['saveDemoNotes', () => a.saveDemoNotes({ bookingId: someId, notes: 'x' })],
      ['saveDemoSettings', () => a.saveDemoSettings({ workingDays: [1], workStart: '10:00', workEnd: '18:00', durationMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxAdvanceDays: 30 })],
      ['addDemoBlockedDate', () => a.addDemoBlockedDate({ date: day })],
      ['removeDemoBlockedDate', () => a.removeDemoBlockedDate({ id: someId })],
      ['addDemoBlockedSlot', () => a.addDemoBlockedSlot({ date: day, start: '10:00', end: '11:00' })],
      ['removeDemoBlockedSlot', () => a.removeDemoBlockedSlot({ id: someId })],
      ['saveDemoRepHours', () => a.saveDemoRepHours({ representativeId: someId, hours: [] })],
    ]
    for (const [who, label, expected] of [[null, 'signed out', /not signed in/i], [alice, 'an ordinary account', /platform administrators only/i]] as const) {
      await check(`all ${attempts.length} refuse ${label}`, async () => {
        as(who)
        for (const [name, run] of attempts) {
          const r = await run()
          assert.match(r.error ?? '', expected, name)
        }
      })
    }

    console.log('admin: confirm → reschedule → complete')
    // The visitor action is rate limited per account, so the admin flow's request is created through the service.
    const flow = await svc.createBooking({ userId: alice.id, fullName: 'Flow Test', email: 'flow@example.test', phone: '+91 98765 43210', preferredWindow: '10_12', interest: null, survey: null })
    const bookingId = flow.id
    as(admin)
    await svc.saveSettings({ ...original, workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '10:00', workEnd: '20:00', durationMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxAdvanceDays: 60 })

    await check('getDemoSlots lists free times', async () => {
      const r = await a.getDemoSlots({ date: day, representativeId: admin.id, bookingId })
      assert.equal(r.error, undefined)
      assert.equal(r.slots?.length, 40)
    })
    await check('scheduleDemo confirms a real slot', async () => {
      assert.deepEqual(await a.scheduleDemo({ bookingId, representativeId: admin.id, date: day, time: '10:30', note: 'first call' }), {})
      assert.equal((await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, bookingId)))[0].status, 'confirmed')
    })
    await check('the same slot is refused for another request', async () => {
      const other = await svc.createBooking({ userId: alice.id, fullName: 'Second', email: 's@example.test', phone: '+91 98765 43210', preferredWindow: '10_12', interest: null, survey: null })
      const r = await a.scheduleDemo({ bookingId: other.id, representativeId: admin.id, date: day, time: '10:30' })
      assert.match(r.error ?? '', /not available/i)
    })
    await check('malformed input is refused with a readable message', async () => {
      assert.match((await a.scheduleDemo({ bookingId: 'nope', representativeId: admin.id, date: day, time: '10:30' })).error ?? '', /./)
      assert.match((await a.scheduleDemo({ bookingId, representativeId: admin.id, date: 'tomorrow', time: '10:30' })).error ?? '', /date/i)
    })
    await check('reschedule, notes, then complete', async () => {
      assert.deepEqual(await a.scheduleDemo({ bookingId, representativeId: admin.id, date: day, time: '11:00' }), {})
      assert.equal((await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, bookingId)))[0].status, 'rescheduled')
      assert.deepEqual(await a.saveDemoNotes({ bookingId, notes: 'asked about KDS' }), {})
      assert.deepEqual(await a.closeDemo({ bookingId, to: 'completed' }), {})
      const b = (await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, bookingId)))[0]
      assert.equal(b.status, 'completed')
      assert.equal(b.adminNotes, 'asked about KDS')
    })
    await check('a completed demo cannot be reopened', async () => {
      assert.match((await a.closeDemo({ bookingId, to: 'cancelled' })).error ?? '', /cannot be moved/i)
    })
    await check('settings: out-of-range values are refused', async () => {
      const ok = { workingDays: [1], workStart: '10:00', workEnd: '18:00', durationMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxAdvanceDays: 30 }
      assert.match((await a.saveDemoSettings({ ...ok, durationMinutes: 2 })).error ?? '', /5 minutes/i)
      assert.match((await a.saveDemoSettings({ ...ok, workEnd: '09:00' })).error ?? '', /end after/i)
      assert.match((await a.saveDemoSettings({ ...ok, workingDays: [9] })).error ?? '', /./)
      assert.match((await a.saveDemoSettings({ ...ok, durationMinutes: Number.NaN })).error ?? '', /./)
    })
  } finally {
    as(null)
    await ownerDb.delete(demoBookings).where(inArray(demoBookings.userId, [alice.id, rl.id, admin.id]))
    await ownerDb.delete(users).where(like(users.email, `${tag}-%`))
    await svc.saveSettings(original)
  }

  if (failures) {
    console.log(`\n${failures} check(s) failed`)
    process.exit(1)
  }
  console.log('\ndemo actions: all checks passed')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
