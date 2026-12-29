import assert from 'node:assert/strict'
import { loadEnv } from './env'

loadEnv()

/**
 * "Book a demo" against a real database (migration 0197): request creation with and without a survey,
 * scheduling, double-booking protection (app AND database), slot release on cancel / complete / no-show,
 * availability rules, ownership, and that a tenant connection cannot see any of it.
 *
 * Needs DATABASE_URL_OWNER and DATABASE_URL. It creates its own users and bookings and removes them again,
 * and it snapshots and restores the shared availability settings row, so it is safe to run repeatedly.
 */
async function main() {
  const { Client } = await import('pg')
  const { eq, inArray, like } = await import('drizzle-orm')
  const { ownerDb } = await import('../db')
  const {
    demoAvailabilitySettings,
    demoBlockedDates,
    demoBlockedSlots,
    demoBookingHistory,
    demoBookings,
    demoRepAvailability,
    users,
  } = await import('../db/schema')
  const svc = await import('../lib/demo/service')
  const { addDays, todayInZone } = await import('../lib/booking/time')

  const tag = `demotest-${Date.now().toString(36)}`
  const mk = async (name: string, admin: boolean) => {
    const [u] = await ownerDb
      .insert(users)
      .values({ email: `${tag}-${name}@example.test`, passwordHash: 'x', fullName: `${tag} ${name}`, isPlatformAdmin: admin })
      .returning({ id: users.id })
    return u.id
  }

  const original = await svc.loadSettings()
  const [originalRow] = await ownerDb.select().from(demoAvailabilitySettings).limit(1)
  const created: string[] = []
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
  const rejects = async (fn: () => Promise<unknown>, match: RegExp) => {
    try {
      await fn()
    } catch (e) {
      assert.match((e as Error).message, match)
      return
    }
    assert.fail('expected a rejection')
  }

  const adminA = await mk('adminA', true)
  const adminB = await mk('adminB', true)
  const alice = await mk('alice', false)
  const bob = await mk('bob', false)
  const mkBooking = async (userId: string, survey: Parameters<typeof svc.createBooking>[0]['survey'] = null) => {
    const r = await svc.createBooking({ userId, fullName: 'Test Person', email: `${tag}@example.test`, phone: '+91 98765 43210', preferredWindow: '10_12', interest: null, survey })
    created.push(r.id)
    return r
  }

  try {
    // Deterministic rules for the run: every day, 10:00–20:00, 15 min, no buffer, no notice.
    await svc.saveSettings({ ...original, workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '10:00', workEnd: '20:00', durationMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxAdvanceDays: 60 })
    const today = todayInZone('Asia/Kolkata')
    const day = addDays(today, 3)
    const day2 = addDays(today, 4)

    console.log('creation')
    const full = await mkBooking(alice, { venueTypes: ['gaming_cafe', 'restaurant'], problem: 'billing_leaks', currentSystem: 'paper', automateFirst: 'timers_billing', scale: '12 PS5 bays' })
    const skipped = await mkBooking(alice, null)
    const partial = await mkBooking(bob, { problem: 'upi_advances' })
    await check('reference is DEMO-XXXXXX and unique', () => {
      for (const r of [full, skipped, partial]) assert.match(r.reference, /^DEMO-[A-HJ-NP-Z2-9]{6}$/)
      assert.equal(new Set([full.reference, skipped.reference, partial.reference]).size, 3)
    })
    await check('a skipped survey creates a valid pending booking with a null survey', async () => {
      const [b] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, skipped.id))
      assert.equal(b.status, 'pending')
      assert.equal(b.survey, null)
      assert.equal(b.scheduledStart, null)
    })
    await check('a partial survey keeps only what was answered', async () => {
      const [b] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, partial.id))
      assert.deepEqual(b.survey, { problem: 'upi_advances' })
    })
    await check('a full survey is stored as structured data', async () => {
      const [b] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, full.id))
      assert.deepEqual(b.survey?.venueTypes, ['gaming_cafe', 'restaurant'])
      assert.equal(b.survey?.scale, '12 PS5 bays')
    })
    await check('creation is recorded in the history', async () => {
      const h = await ownerDb.select().from(demoBookingHistory).where(eq(demoBookingHistory.bookingId, full.id))
      assert.deepEqual(h.map((x) => [x.action, x.toStatus]), [['created', 'pending']])
    })
    await check('a bad window is refused by the database', async () => {
      await rejects(() => svc.createBooking({ userId: alice, fullName: 'x y', email: 'a@b.co', phone: '+91 98765 43210', preferredWindow: '3_4', interest: null, survey: null }), /./)
    })

    console.log('scheduling & double-booking')
    await check('available slots are listed for a representative', async () => {
      const s = await svc.availableSlots(day, adminA)
      assert.ok(s.some((x) => x.time === '10:00'))
      assert.equal(s.length, 40, '10:00–20:00 at 15 minutes is 40 slots')
    })
    await check('confirming moves pending → confirmed with the real slot', async () => {
      await svc.scheduleBooking(adminA, { bookingId: full.id, representativeId: adminA, date: day, time: '10:00' })
      const [b] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, full.id))
      assert.equal(b.status, 'confirmed')
      assert.equal(b.durationMinutes, 15)
      assert.equal(b.representativeId, adminA)
      assert.equal(b.scheduledEnd!.getTime() - b.scheduledStart!.getTime(), 15 * 60_000)
    })
    await check('the taken slot disappears from availability', async () => {
      assert.ok(!(await svc.availableSlots(day, adminA)).some((x) => x.time === '10:00'))
    })
    await check('a second demo cannot take the same representative slot', async () => {
      await rejects(() => svc.scheduleBooking(adminA, { bookingId: skipped.id, representativeId: adminA, date: day, time: '10:00' }), /not available/i)
    })
    await check('a different representative can take that time', async () => {
      await svc.scheduleBooking(adminA, { bookingId: skipped.id, representativeId: adminB, date: day, time: '10:00' })
    })
    await check('an off-grid time is refused', async () => {
      await rejects(() => svc.scheduleBooking(adminA, { bookingId: partial.id, representativeId: adminA, date: day, time: '10:07' }), /not available/i)
    })
    await check('a customer account cannot be a representative', async () => {
      await rejects(() => svc.scheduleBooking(adminA, { bookingId: partial.id, representativeId: alice, date: day, time: '11:00' }), /team member/i)
    })
    await check('the database itself refuses an overlapping active booking', async () => {
      const client = new Client({ connectionString: process.env.DATABASE_URL_OWNER })
      await client.connect()
      try {
        const [fb] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, full.id))
        await client.query(
          `update public.demo_bookings set status='confirmed', representative_id=$2, scheduled_start=$3, scheduled_end=$4, hold_end=$4, duration_minutes=15 where id=$1`,
          [partial.id, adminA, fb.scheduledStart, fb.scheduledEnd],
        )
        assert.fail('overlap was accepted')
      } catch (e) {
        assert.equal((e as { code?: string }).code, '23P01')
      } finally {
        await client.end()
      }
    })
    await check('two admins racing for one slot: exactly one wins', async () => {
      const a = await mkBooking(alice)
      const b = await mkBooking(bob)
      const results = await Promise.allSettled([
        svc.scheduleBooking(adminA, { bookingId: a.id, representativeId: adminA, date: day2, time: '12:00' }),
        svc.scheduleBooking(adminB, { bookingId: b.id, representativeId: adminA, date: day2, time: '12:00' }),
      ])
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    })

    console.log('reschedule, cancel, complete, no-show')
    await check('rescheduling frees the old slot and records it', async () => {
      await svc.scheduleBooking(adminA, { bookingId: full.id, representativeId: adminA, date: day, time: '10:15' })
      const [b] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, full.id))
      assert.equal(b.status, 'rescheduled')
      const s = (await svc.availableSlots(day, adminA)).map((x) => x.time)
      assert.ok(s.includes('10:00') && !s.includes('10:15'))
      const h = await ownerDb.select().from(demoBookingHistory).where(eq(demoBookingHistory.bookingId, full.id))
      assert.ok(h.some((x) => x.action === 'rescheduled' && x.fromStatus === 'confirmed'))
    })
    await check('cancelling releases the slot', async () => {
      await svc.closeBooking(adminA, full.id, 'cancelled', 'customer asked')
      assert.ok((await svc.availableSlots(day, adminA)).some((x) => x.time === '10:15'))
    })
    await check('a cancelled demo is final', async () => {
      await rejects(() => svc.closeBooking(adminA, full.id, 'completed', null), /cannot be moved/i)
      await rejects(() => svc.scheduleBooking(adminA, { bookingId: full.id, representativeId: adminA, date: day, time: '11:00' }), /cannot be moved/i)
    })
    await check('a pending request cannot be completed or marked no-show', async () => {
      await rejects(() => svc.closeBooking(adminA, partial.id, 'completed', null), /cannot be moved/i)
      await rejects(() => svc.closeBooking(adminA, partial.id, 'no_show', null), /cannot be moved/i)
    })
    await check('completed and no-show demos no longer hold a slot', async () => {
      await svc.closeBooking(adminA, skipped.id, 'completed', null) // adminB 10:00
      assert.ok((await svc.availableSlots(day, adminB)).some((x) => x.time === '10:00'))
      const x = await mkBooking(alice)
      await svc.scheduleBooking(adminA, { bookingId: x.id, representativeId: adminB, date: day, time: '13:00' })
      await svc.closeBooking(adminA, x.id, 'no_show', null)
      assert.ok((await svc.availableSlots(day, adminB)).some((s) => s.time === '13:00'))
    })
    await check('reassigning onto a busy representative is refused', async () => {
      const p = await mkBooking(alice)
      const q = await mkBooking(bob)
      await svc.scheduleBooking(adminA, { bookingId: p.id, representativeId: adminA, date: day, time: '15:00' })
      await svc.scheduleBooking(adminA, { bookingId: q.id, representativeId: adminB, date: day, time: '15:00' })
      await rejects(() => svc.assignRepresentative(adminA, q.id, adminA), /already has a demo/i)
    })
    await check('notes are saved and logged', async () => {
      await svc.saveNotes(adminA, partial.id, '  call back after lunch ')
      const [b] = await ownerDb.select().from(demoBookings).where(eq(demoBookings.id, partial.id))
      assert.equal(b.adminNotes, 'call back after lunch')
      const h = await ownerDb.select().from(demoBookingHistory).where(eq(demoBookingHistory.bookingId, partial.id))
      assert.ok(h.some((x) => x.action === 'note'))
    })

    console.log('availability rules')
    const day3 = addDays(today, 5)
    await check('a blocked date removes every slot', async () => {
      await svc.addBlockedDate(day3, tag)
      assert.equal((await svc.availableSlots(day3, adminA)).length, 0)
      const { dates } = await svc.listBlocked()
      await svc.removeBlockedDate(dates.find((d) => d.reason === tag)!.id)
      assert.equal((await svc.availableSlots(day3, adminA)).length, 40)
    })
    await check('a blocked time range removes just that range', async () => {
      await svc.addBlockedSlot(day3, '10:00', '11:00', tag)
      const t = (await svc.availableSlots(day3, adminA)).map((x) => x.time)
      assert.ok(!t.includes('10:00') && !t.includes('10:45') && t.includes('11:00'))
      const { slots } = await svc.listBlocked()
      for (const s of slots.filter((s) => s.reason === tag)) await svc.removeBlockedSlot(s.id)
    })
    await check('representative hours replace the global hours for that person', async () => {
      const dow = new Date(`${day3}T12:00:00Z`).getUTCDay()
      await svc.saveRepHours(adminB, [{ dayOfWeek: dow, start: '14:00', end: '15:00' }])
      const t = (await svc.availableSlots(day3, adminB)).map((x) => x.time)
      assert.deepEqual(t, ['14:00', '14:15', '14:30', '14:45'])
      assert.equal((await svc.availableSlots(day3, adminA)).length, 40, 'other representatives are unaffected')
      await svc.saveRepHours(adminB, [])
    })
    await check('minimum notice and the booking window are enforced', async () => {
      await svc.saveSettings({ ...original, workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '10:00', workEnd: '20:00', durationMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxAdvanceDays: 2 })
      assert.equal((await svc.availableSlots(addDays(today, 3), adminA)).length, 0, 'beyond the window')
      assert.equal((await svc.availableSlots(addDays(today, -1), adminA)).length, 0, 'in the past')
    })
    await check('settings reject inverted hours and no working days', async () => {
      await rejects(() => svc.saveSettings({ ...original, workStart: '18:00', workEnd: '10:00' }), /end after/i)
      await rejects(() => svc.saveSettings({ ...original, workingDays: [] }), /working day/i)
    })

    console.log('access')
    await check('a customer sees only their own booking', async () => {
      assert.equal((await svc.myBooking(alice, full.reference))?.reference, full.reference)
      assert.equal(await svc.myBooking(bob, full.reference), null, "someone else's reference reads as not found")
      assert.equal(await svc.myBooking(alice, partial.reference), null)
      assert.equal((await svc.myBookings(alice)).every((b) => !!b.reference), true)
    })
    await check('the customer view carries no admin notes or history', async () => {
      const mine = (await svc.myBooking(bob, partial.reference)) as Record<string, unknown>
      assert.ok(!('adminNotes' in mine) && !('history' in mine))
    })
    await check('a tenant (arena_app) connection cannot read or write demo data', async () => {
      const app = new Client({ connectionString: process.env.DATABASE_URL })
      await app.connect()
      try {
        let rows = -1
        try {
          rows = (await app.query('select id from public.demo_bookings')).rowCount ?? -1
        } catch (e) {
          assert.equal((e as { code?: string }).code, '42501', 'permission denied')
          rows = 0
        }
        assert.equal(rows, 0, 'no rows visible')
        await assert.rejects(() => app.query("insert into public.demo_availability_settings(id) values (false)"))
        await assert.rejects(() => app.query('select * from public.demo_booking_history'), /./).catch(async () => {
          assert.equal((await app.query('select * from public.demo_booking_history')).rowCount, 0)
        })
      } finally {
        await app.end()
      }
    })
    await check('a schedule must be all-or-nothing and active demos need a slot', async () => {
      const client = new Client({ connectionString: process.env.DATABASE_URL_OWNER })
      await client.connect()
      try {
        await assert.rejects(() => client.query(`update public.demo_bookings set scheduled_start = now() where id = $1`, [partial.id]), /demo_bookings_schedule_all_or_none/)
        await assert.rejects(() => client.query(`update public.demo_bookings set status = 'confirmed' where id = $1`, [partial.id]), /demo_bookings_active_needs_slot/)
      } finally {
        await client.end()
      }
    })
  } finally {
    if (created.length) await ownerDb.delete(demoBookings).where(inArray(demoBookings.id, created))
    await ownerDb.delete(demoRepAvailability).where(inArray(demoRepAvailability.representativeId, [adminA, adminB]))
    await ownerDb.delete(demoBlockedDates).where(eq(demoBlockedDates.reason, tag))
    await ownerDb.delete(demoBlockedSlots).where(eq(demoBlockedSlots.reason, tag))
    await ownerDb.delete(users).where(like(users.email, `${tag}-%`))
    if (originalRow) {
      await ownerDb
        .update(demoAvailabilitySettings)
        .set({
          timezone: originalRow.timezone,
          workingDays: originalRow.workingDays,
          workStart: originalRow.workStart,
          workEnd: originalRow.workEnd,
          durationMinutes: originalRow.durationMinutes,
          bufferMinutes: originalRow.bufferMinutes,
          minNoticeHours: originalRow.minNoticeHours,
          maxAdvanceDays: originalRow.maxAdvanceDays,
        })
        .where(eq(demoAvailabilitySettings.id, true))
    }
  }

  if (failures) {
    console.log(`\n${failures} check(s) failed`)
    process.exit(1)
  }
  console.log('\ndemo bookings: all checks passed')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
