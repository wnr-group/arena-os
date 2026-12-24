/**
 * priceElapsedTime — the money core of a walk-in session (M21 #2).
 *
 * A reserved booking is priced once, up front, from a fixed start/end (see
 * lib/booking/service.ts's priceBookingSlots). A walk-in's open tab isn't
 * known until checkout: the only inputs are "when did it start" and "when
 * did it end", so the elapsed time itself has to be turned into a price,
 * honouring the SAME per-segment happy-hour behaviour a reserved booking
 * would get if it happened to straddle a happy-hour boundary.
 *
 * Pure (no DB, no 'server-only') so it's directly unit-testable — every
 * caller resolves the resource's rate and the tenant's happy-hour rows
 * itself and simply hands them in. Its output is one BillLine; tax and
 * discount are NOT this function's job — they ride the existing priceBill
 * path (lib/billing/pricing.ts) exactly like every other line.
 *
 * ── the algorithm ────────────────────────────────────────────────────────
 * 1. elapsedMinutes = end − start.
 * 2. billableMinutes = max(30, ceil to the next 15) — the 30-min minimum and
 *    15-min round-up apply to TIME, never to money: rounding a segment's
 *    money instead of its minutes would silently overcharge/undercharge
 *    whichever happy-hour segment happened to sit at the rounded edge.
 * 3. Walk [start, billableEnd) as a sequence of segments, split at every
 *    happy-hour rule's own start/end that falls strictly inside the window
 *    — those are exactly the instants the effective rate can change. Price
 *    each segment at (minutes / 60) × the rate in force for that segment
 *    (the resource rate, or the resource rate net of the biggest-discount
 *    happy-hour rule active at that instant — same tie-break as
 *    applyHappyHour).
 * 4. Sum the UNROUNDED segment prices, then round2 exactly once at the end.
 *    Rounding each segment first would drift from what a reserved booking
 *    covering the same window and rate would total — round2 is for MONEY,
 *    applied once, at the boundary where a number becomes a rupee figure.
 *
 * ── head_count (M21 per-head #2) ─────────────────────────────────────────
 * A per_head resource's `rate` already means "per player" (see
 * priceBookingSlots' doc comment), so head_count is a plain multiplier over
 * the whole priced total — applied ONCE, after every segment (including any
 * happy-hour split) is summed, not per-segment. Because it's a constant
 * factor across every segment, multiplying the sum first and multiplying
 * each segment first are mathematically identical; doing it once here keeps
 * the single-round2-at-the-end discipline intact. Defaults to 1 so every
 * per_resource caller (every one that existed before this ticket) is
 * unaffected. Re-pricing at a NEW head_count (an edited session) is just
 * calling this again with the new value — head_count is never baked into a
 * cached rate.
 */
import { timeInZone } from '@/lib/format'
import { round2, type BillLine } from './pricing'
import { discountAmount, type HappyHourRule } from '@/lib/happy-hours/apply'
import { todayInZone, weekdayInZone, zonedTimeToUtc, addDays } from '@/lib/booking/time'

const MINUTE_MS = 60_000
const ROUND_TO_MINUTES = 15
const MIN_BILLABLE_MINUTES = 30

/** Round `minutes` UP to the next multiple of `step`. */
function ceilToStep(minutes: number, step: number): number {
  return Math.ceil(minutes / step) * step
}

/**
 * `rule`'s [start, end) as absolute instants (ms), ANCHORED on the local
 * calendar date `dateStr` (the day the window STARTS, which is the day matched
 * against daysOfWeek), or null if the rule doesn't run that day.
 *
 * An OVERNIGHT window (endTime < startTime, e.g. a 22:00–01:00 late-night
 * rate) ends on the NEXT calendar day — so "Friday 22:00–01:00" is Friday
 * 22:00 through Saturday 01:00, and its Saturday-morning tail is found by
 * anchoring on Friday (see ruleActiveAt / the boundary loop, which both look a
 * day back to catch it). endTime === startTime is a degenerate/empty window
 * and yields null.
 */
function ruleWindowOnDate(
  rule: HappyHourRule,
  dateStr: string,
  tenantTimezone: string,
): { startsAt: number; endsAt: number } | null {
  if (!rule.isActive) return null
  if (!rule.daysOfWeek.includes(weekdayInZone(dateStr, tenantTimezone))) return null
  const startTime = rule.startTime.slice(0, 5)
  const endTime = rule.endTime.slice(0, 5)
  if (endTime === startTime) return null
  // endTime < startTime → the window wraps past midnight, so it ends on the
  // day after its anchor date.
  const endDateStr = endTime < startTime ? addDays(dateStr, 1) : dateStr
  return {
    startsAt: zonedTimeToUtc(dateStr, startTime, tenantTimezone).getTime(),
    endsAt: zonedTimeToUtc(endDateStr, endTime, tenantTimezone).getTime(),
  }
}

/**
 * The rule in force at `instantMs`, or null. Half-open per rule window
 * ([start, end)): the rate reverts exactly AT a rule's end time, matching
 * how the worked example (a session crossing a happy hour's own end)
 * prices — deliberately NOT the end-inclusive-to-the-minute reading
 * activeHappyHours uses for a single point-in-time order (a different,
 * separately-documented concern there).
 */
function ruleActiveAt(
  instantMs: number,
  rules: HappyHourRule[],
  rate: number,
  tenantTimezone: string,
): HappyHourRule | null {
  const dateStr = todayInZone(tenantTimezone, new Date(instantMs))
  // Check the instant's own day AND the day before: an overnight window
  // anchored on the previous day (e.g. Fri 22:00–01:00) covers the early hours
  // of this one.
  const prevDateStr = addDays(dateStr, -1)
  const live = rules.filter((r) =>
    [prevDateStr, dateStr].some((anchor) => {
      const w = ruleWindowOnDate(r, anchor, tenantTimezone)
      return w !== null && instantMs >= w.startsAt && instantMs < w.endsAt
    }),
  )
  if (live.length === 0) return null
  // Biggest discount wins — the same deterministic tie-break applyHappyHour
  // uses when more than one rule is live at once.
  return live.reduce((a, b) => (discountAmount(rate, b) > discountAmount(rate, a) ? b : a))
}

/**
 * The actual instant a session of [start, end) bills THROUGH — end rounded up
 * to the next 15-minute step, with a 30-minute floor. This is what M21 #4's
 * checkout writes onto `booking_slots.ends_at` (not the operator's raw chosen
 * end), so the stored slot's own duration always matches what was billed —
 * exported so a caller needing that instant (not just the price) doesn't
 * re-derive the same rounding rule a second time.
 */
export function billableEndTime(start: Date, end: Date): Date {
  const elapsedMinutes = Math.max(0, (end.getTime() - start.getTime()) / MINUTE_MS)
  const billableMinutes = Math.max(MIN_BILLABLE_MINUTES, ceilToStep(elapsedMinutes, ROUND_TO_MINUTES))
  return new Date(start.getTime() + billableMinutes * MINUTE_MS)
}

export type SegmentedPrice = {
  /** Unrounded — the caller rounds once, after any head_count multiplier. */
  total: number
  /** Whether at least one segment actually billed at a discounted rate —
   *  false means this window reproduces plain `rate × hours` exactly, so a
   *  caller can skip any special-cased snapshotting (see priceBookingSlots'
   *  and loadBookingLines' happyHourApplied handling). */
  discounted: boolean
}

/**
 * Price a fixed `[start, end)` window against `rate`, splitting at every
 * happy-hour rule boundary strictly inside it and discounting each segment.
 * This is the shared core both priceElapsedTime (below, a walk-in's ROUNDED
 * elapsed time) and priceBookingSlots (lib/booking/service.ts, a RESERVED
 * booking's exact, already-known start/end — no 30-min floor or 15-min
 * round-up applies there, since a reserved slot's end is a firm commitment,
 * not an elapsed measurement) use — one rule-matching/tie-break
 * implementation, so the two engines can never resolve a boundary
 * differently.
 *
 * Half-open per rule window ([start, end)) throughout — see ruleActiveAt.
 */
export function priceTimeRangeSegments(
  start: Date,
  end: Date,
  rate: number,
  happyHours: HappyHourRule[],
  tenantTimezone: string,
): SegmentedPrice {
  const startMs = start.getTime()
  const endMs = end.getTime()

  // Segment boundaries: the window's own edges, plus every happy-hour rule
  // edge that falls strictly inside it — the only instants the effective
  // rate can change.
  const boundaries = new Set<number>([startMs, endMs])
  const lastDate = todayInZone(tenantTimezone, new Date(endMs))
  // Start a day BEFORE the window: an overnight window anchored on the prior
  // day can end inside it (e.g. its 01:00 tail). Edges outside
  // [startMs, endMs) are filtered out below, so the extra day is safe.
  for (let d = addDays(todayInZone(tenantTimezone, start), -1); ; d = addDays(d, 1)) {
    for (const rule of happyHours) {
      const w = ruleWindowOnDate(rule, d, tenantTimezone)
      if (!w) continue
      if (w.startsAt > startMs && w.startsAt < endMs) boundaries.add(w.startsAt)
      if (w.endsAt > startMs && w.endsAt < endMs) boundaries.add(w.endsAt)
    }
    if (d === lastDate) break
  }
  const sorted = [...boundaries].sort((a, b) => a - b)

  let total = 0
  let discounted = false
  for (let i = 0; i < sorted.length - 1; i++) {
    const segStartMs = sorted[i]
    const segEndMs = sorted[i + 1]
    const minutes = (segEndMs - segStartMs) / MINUTE_MS
    if (minutes <= 0) continue
    const active = ruleActiveAt(segStartMs, happyHours, rate, tenantTimezone)
    const effectiveRate = active ? Math.max(0, rate - discountAmount(rate, active)) : rate
    if (active) discounted = true
    total += (minutes / 60) * effectiveRate
  }

  return { total, discounted }
}

/**
 * Price an elapsed-time session (a walk-in's open tab, or any start→end
 * window on an hourly resource) into a single `kind: 'booking'` BillLine.
 *
 * `taxPercent` is left at 0 — the caller snapshots the resource type's own
 * tax rate onto the line, same as lib/billing/invoice.ts's loadBookingLines
 * does for a reserved booking.
 */
export function priceElapsedTime(
  start: Date,
  end: Date,
  rate: number,
  happyHours: HappyHourRule[],
  tenantTimezone: string,
  /** Player count for a per_head resource (M21 per-head #2) — a plain
   *  multiplier over the full duration. 1 (the default) for a per_resource
   *  resource, i.e. every call site that predates this parameter. */
  headCount: number = 1,
): BillLine {
  const billableEnd = billableEndTime(start, end)
  const { total } = priceTimeRangeSegments(start, billableEnd, rate, happyHours, tenantTimezone)

  return {
    description: `${timeInZone(start, tenantTimezone)}–${timeInZone(billableEnd, tenantTimezone)}`,
    kind: 'booking',
    qty: 1,
    unitPrice: round2(total * headCount),
    taxPercent: 0,
  }
}
