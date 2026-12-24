export function formatMoney(amount: number | string, currency = 'INR'): string {
  const n = typeof amount === 'string' ? Number(amount) : amount
  // A non-numeric string reaches this from a numeric column that was null or
  // malformed. Rendering "₹NaN" is worse than rendering the raw value.
  if (!Number.isFinite(n)) return `${currency} ${String(amount)}`
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(n)
  } catch {
    // Intl throws RangeError on a MALFORMED currency code ("A1B", "12$"), which
    // `check (length(currency) = 3)` in migration 0079 does not exclude. Every
    // billing screen formats a currency that came from that column, so without
    // this catch one bad row is a hard render crash for the whole page.
    return `${currency} ${n.toFixed(2)}`
  }
}

/**
 * `formatMoney` with the argument order the billing screens read best —
 * currency first, because that is what varies between rows there.
 *
 * A thin adapter, NOT a second implementation: it delegates, so the rounding
 * rule and the malformed-currency fallback are defined exactly once. Five M16
 * components had each grown their own `money()` with three different
 * `maximumFractionDigits` and only two of the five guarding Intl at all, which
 * is how the platform dashboard came to round MRR to whole rupees while the
 * drill-down beside it showed paise.
 */
export const money = (currency: string, amount: number | string): string =>
  formatMoney(amount, currency)

/**
 * 12-hour clock text ('9:05 AM') from Intl parts.
 *
 * Built from parts rather than `hour12: true` output: newer ICU puts a narrow
 * no-break space before the AM/PM marker and older ICU a plain one, so the
 * server and the browser can render different bytes for the same instant — a
 * hydration mismatch. Assembling it here makes the text identical everywhere.
 */
function clock12(parts: Intl.DateTimeFormatPart[]): string {
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('hour')}:${get('minute')} ${get('dayPeriod').replace(/\./g, '').toUpperCase()}`
}

/** An instant as a 12-hour wall time ('2:30 PM') in `timeZone`. Display only —
 *  use formatTimeInZone() (lib/booking/time) for a 24-hour 'HH:mm' machine value. */
export function timeInZone(iso: string | Date, timeZone: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return clock12(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(d),
  )
}

/** An instant as 12-hour time in the RUNTIME's own timezone — for screens that have no
 *  venue zone to hand (a kitchen display's pickup badge). Prefer timeInZone() when one exists. */
export function localTime12(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return clock12(new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d))
}

/** A whole hour for an axis label: 9 → '9 AM', 13 → '1 PM', 0 or 24 → '12 AM'. Compact on purpose —
 *  an hourly axis has no room for '9:00 AM'. */
export function formatHour12(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  return `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`
}

/**
 * A stored wall-clock string ('14:30' or Postgres '14:30:00') → '2:30 PM'.
 * Display only: the stored value and the API keep 24-hour 'HH:mm'. Anything
 * that does not parse comes back unchanged rather than as 'NaN:NaN'.
 */
export function formatTime12(time: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(time)
  if (!m) return time
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 24 || min > 59) return time
  const h24 = h % 24
  return `${h24 % 12 === 0 ? 12 : h24 % 12}:${String(min).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`
}

/** An instant (unlike `prettyDate`, which takes a plain 'YYYY-MM-DD' with no
 *  timezone of its own) rendered as 'Fri, 28 Aug' in the given zone — the
 *  calendar date that instant falls on there, worded for a human. */
export function dateInZone(iso: string | Date, timeZone: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d)
}

/**
 * An instant → a date WITH the year (dateWithYearInZone), and → a date with a time.
 * (Distinct from dateInZone() above, which words a date as 'Fri, 28 Aug'.) Both pinned (0129).
 *
 * ── Why these exist ────────────────────────────────────────────────────────
 *
 * `Date.toLocaleString()` and `toLocaleDateString()` format in the RUNTIME's
 * locale and timezone. In a 'use client' component that is rendered twice —
 * once on the server during SSR, once in the browser on hydration — and the two
 * runtimes rarely agree:
 *
 *   server (en-GB, UTC)      8/9/2026, 5:01:12 pm
 *   browser (en-US, IST)     9/8/2026, 5:01:12 PM
 *
 * React sees different text and throws a hydration error, discarding the
 * server's tree for that subtree. Passing only a LOCALE is not enough either:
 * the timezone still comes from the runtime, so any format carrying a time
 * mismatches whenever the server and the viewer are in different zones, and a
 * date-only format mismatches whenever they fall on different calendar days.
 *
 * Pinning BOTH is what makes the output a pure function of its input, so the
 * two renders agree by construction. Same rule prettyDate() and timeInZone()
 * already follow; these two just cover the shapes those did not.
 *
 * The timezone is REQUIRED rather than defaulted, because "which clock is this
 * timestamp on" is a question the caller has to answer — the venue's, for
 * anything an operator reads; UTC for platform-level facts that belong to no
 * venue. A default would let a caller skip the question and get UTC silently.
 */
export function dateWithYearInZone(at: string | Date, timeZone: string): string {
  const d = typeof at === 'string' ? new Date(at) : at
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d)
}

/** The same instant, with the time of day. 12-hour, like timeInZone(). */
export function dateTimeInZone(at: string | Date, timeZone: string): string {
  const d = typeof at === 'string' ? new Date(at) : at
  return `${dateWithYearInZone(d, timeZone)}, ${timeInZone(d, timeZone)}`
}

/** An instant as 'Fri, 28 Aug, 2:30 PM'-style short date + time, no year. For logs and feeds. */
export function shortDateTimeInZone(at: string | Date, timeZone: string): string {
  const d = typeof at === 'string' ? new Date(at) : at
  const date = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(d)
  return `${date}, ${timeInZone(d, timeZone)}`
}

/** 'YYYY-MM' → 'August 2026'. UTC throughout — a calendar month has no timezone of its own. */
export function formatPayrollPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** 'YYYY-MM' shifted by `delta` calendar months (negative moves back). UTC — a month has no timezone. */
export function shiftPayrollPeriod(period: string, delta: number): string {
  const [year, month] = period.split('-').map(Number)
  const d = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Render a plain calendar date — 'YYYY-MM-DD' — as 'Fri, 28 Aug 2026'.
 *
 * ── The input has NO timezone, and that is the whole point ──────────────────
 *
 * Every caller passes a date that is already resolved to the right calendar:
 * `todayInZone(tz, instant)` for a timestamptz, or a plain `date` column
 * (customers.dob, expenses.spent_on, a roster day). By the time it arrives here
 * the question "which day was that in the venue's zone?" has already been
 * answered. This function only has to word it.
 *
 * ── Why it used to be wrong at UTC+12 and beyond ────────────────────────────
 *
 * It built the date at 12:00 UTC and formatted THAT INSTANT in the caller's
 * timezone. Noon is a safe anchor for any offset within ±11 hours, but it is
 * not safe further out: 2026-08-28T12:00Z is already 2026-08-29T00:00 in
 * Pacific/Auckland (UTC+12), so a venue there saw every date rendered one day
 * late — and Pacific/Kiritimati (UTC+14) the same. Sydney, Tokyo, Kolkata and
 * everything westward were unaffected, which is why it survived this long.
 *
 * The fix is not a bigger anchor — there isn't one that works for both ends of
 * the range. It is to stop converting at all: build the date at UTC midnight
 * and format it in UTC, so the calendar date that came in is the calendar date
 * that goes out, at every offset from UTC-12 to UTC+14.
 *
 * `_timeZone` is accepted and deliberately ignored. Roughly twenty call sites
 * pass it, and several read better for saying which venue the date belongs to
 * (`prettyDate(todayInZone(tz, d), tz)`); keeping the parameter avoids touching
 * all of them for a change that must not alter behaviour anywhere else. It is
 * optional so new callers need not pass anything.
 */
export function prettyDate(dateStr: string, _timeZone?: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d)))
}
