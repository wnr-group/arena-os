'use client'

import { useEffect, useMemo, useState, useTransition, type ReactNode } from 'react'
import { StatCard } from '@/components/ui/StatCard'
import { EmptyState } from '@/components/ui/EmptyState'
import { PaginationBar } from '@/components/ui/PaginationBar'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  History,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  UserCheck,
  ReceiptText,
} from 'lucide-react'
import { toast } from 'sonner'
import { TakeOrderDialog, type CategoryOption, type MenuItemOption } from '@/components/orders/TakeOrderDialog'

import { formatHour12, formatMoney, timeInZone, prettyDate } from '@/lib/format'
import { RangePresetBar } from './RangePresetBar'
import { BookingDetailPanel, advanceGapOf, type OrderSummary } from './BookingDetailPanel'
import {
  PAYMENT_BADGE,
  PAYMENT_LABELS,
  REFUND_REQUIRED_BADGE,
  REFUND_REQUIRED_LABEL,
  SOURCE_BADGE,
  SOURCE_LABELS,
  STATUS_BADGE,
  STATUS_LABELS,
  statusText,
} from './bookingBadges'
import type { RangePreset } from '@/lib/booking/ranges'
import { lateEntryLabel } from '@/lib/booking/late-entry'
import { zonedTimeToUtc } from '@/lib/booking/time'
import type { HappyHourRule } from '@/lib/happy-hours/apply'

type Resource = {
  id: string
  name: string
  resourceTypeId: string
  typeName: string
  status: string
  imageUrl: string | null
}
type Slot = {
  slotId: string
  resourceId: string
  startsAt: string
  /** Null for an open-tab walk-in still running (M21) — no committed end
   *  until checkout. Rendered as an open-ended "Ongoing" bar/label rather
   *  than a fixed time range. */
  endsAt: string | null
  bookingId: string
  bookingNumber: string
  customerName: string | null
  customerPhone: string | null
  status: string
  source: string
  total: string
  /** Rupees, 2dp — DISPLAY ONLY. The server re-reads this to charge. */
  deposit: string
  /** M36 #3: when an unpaid pending_payment hold lapses (ISO); null otherwise. */
  paymentHoldExpiresAt?: string | null
  /** A payment is on record for a booking that no longer holds a slot — refund by hand. */
  depositReviewRequired?: boolean
  /** M26 #5: this SLOT's own frozen total (booking_slots.slot_total) —
   *  summed across a booking's active slots to get its "known total" for
   *  the live, pre-bill "Part paid" indicator. Not the same figure as
   *  `total` above (bookings.total), which is post-discount. */
  slotTotal: string
  /** M26 #5: cash collected before this booking existed — '0.00' for every
   *  non-gaming_cafe tenant and every booking with nothing collected
   *  upfront. Repeated identically on every slot of the same booking, same
   *  as `deposit`/`total` above. */
  advancePaid: string
  /** M26 #5 (CodeRabbit follow-up): the booking's TRUE known total — sum of
   *  slot_total across EVERY active slot of the booking, tenant-wide, not
   *  just the ones overlapping the currently-viewed day (a booking can span
   *  multiple resources/days; createBookingCore only rejects overlaps on
   *  the SAME resource). Repeated identically on every slot of the booking,
   *  same as advancePaid/total/deposit above. Same figure
   *  unbilledAdvanceCheck (lib/booking/service.ts) uses for the completion
   *  gate — using anything else here risks the live badge disagreeing with
   *  what actually blocks completion. */
  bookingActiveSlotTotal: string
  /** False once the booking is cancelled/no-show (trg_bookings_sync_slots,
   *  0003) — the resource is free again. The Timeline only draws active
   *  slots; the Bookings table shows every status regardless. */
  active: boolean
  cancellationReason: string | null
  /** M28: true when the booking was entered after the session happened. */
  backdated: boolean
  /** When the booking row was actually created (ISO) — the "recorded" half of a late entry. */
  bookingCreatedAt: string
}
export type { OrderItemLine, OrderSummary } from './BookingDetailPanel'

const STATUS_STYLE: Record<string, string> = {
  confirmed: 'bg-blue-500/85 text-white',
  checked_in: 'bg-emerald-500/85 text-white',
  completed: 'bg-zinc-400/80 text-white',
}
/** Checked in, but a bill has been raised and is still owed — no longer "in
progress", not yet "completed" (that only happens once it's fully paid). */
const BILLED_STYLE = 'bg-amber-500/85 text-white'
type View = 'timeline' | 'bookings'

export function BookingsView({
  counterButton,
  counterSales,
  branchId,
  branchName,
  timeZone,
  currency,
  date,
  prevDate,
  nextDate,
  today,
  closed,
  openMin,
  closeMin,
  resources,
  slots,
  categories,
  menuItems,
  happyHours,
  popularItemIds,
  ordersByBooking,
  venueName,
  depositStates,
  paymentStates,
  canRequestVoidComp,
  canToggle86,
  showFoodOrdering,
  canRecordBackdated = false,
  activeRange = null,
  hasExplicitDate = false,
  canEditAddons = false,
  canReschedule = false,
}: {
  branchId: string
  branchName: string
  timeZone: string
  currency: string
  date: string
  prevDate: string
  nextDate: string
  today: string
  closed: boolean
  openMin: number
  closeMin: number
  resources: Resource[]
  slots: Slot[]
  categories: CategoryOption[]
  menuItems: MenuItemOption[]
  happyHours: HappyHourRule[]
  popularItemIds?: string[]
  ordersByBooking: Record<string, OrderSummary[]>
  venueName: string
  /** bookingId → deposit state, read from payment_intents (AROS-49). */
  depositStates: Record<string, 'pending' | 'paid'>
  /**
   * bookingId → where the booking stands with the till. Absent means no live
   * invoice: either it has not been billed yet, or its bill was voided.
   * Figures are the invoice's own, captured payments only — the same ones the
   * payment panel and the receipt show.
   */
  paymentStates: Record<
    string,
    {
      status: 'issued' | 'partially_paid' | 'paid' | 'partially_refunded' | 'refunded'
      invoiceId: string
      invoiceNumber: string
      total: number
      paid: number
      balance: number
      refunded: number
    }
  >
  /** Gates the void/comp button — a UI nicety only; requestVoidOrderItem
   *  re-checks the role server-side regardless (M17 #6). A manager/owner's
   *  request is applied immediately; anyone else's goes to the approval
   *  queue at /orders/void-requests. */
  canRequestVoidComp: boolean
  /** Gates the inline 86/un-86 toggle in TakeOrderDialog — a UI nicety only;
   *  setMenuItemAvailability re-checks canManageKitchen() server-side
   *  regardless (M17 #7). */
  canToggle86: boolean
  /** Studio tenants (recording_studio/podcast_studio/dance_studio/vr_centre,
   *  see lib/booking/studio-setups.ts) don't sell food — hides the header
   *  "Take order" button and the per-booking "Food orders" panel/"Add
   *  order" link entirely, rather than just disabling them. Every other
   *  industry (gaming_cafe, restaurant) is unaffected. */
  showFoodOrdering: boolean
  /** Owner/manager only (M28) — shows the "Record past booking" entry point. The action itself re-checks the role. */
  canRecordBackdated?: boolean
  /** Preset that produced this single-day view (yesterday), if any. */
  activeRange?: RangePreset | null
  /** True when the URL carried a valid ?date= (no chip is highlighted). */
  hasExplicitDate?: boolean
  /** M33 — shows the "Add-ons" correction button. setBookingSlotAddons re-checks the role server-side. */
  canEditAddons?: boolean
  /** Owner/manager only — shows "Reschedule". rescheduleBooking re-checks the role server-side. */
  /** M41: the "Counter order" button and the Counter sales list, built server-side only when the venue, role and plan allow. */
  counterButton?: ReactNode
  counterSales?: ReactNode
  canReschedule?: boolean
}) {
  const router = useRouter()
  const [view, setView] = useState<View>('timeline')
  const [selected, setSelected] = useState<Slot | null>(null)
  const [orderDialog, setOrderDialog] = useState<{ bookingId?: string; bookingLabel?: string } | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | string>('all')
  const [tablePage, setTablePage] = useState(1)
  const [tablePageSize, setTablePageSize] = useState(25)
  const [refreshing, startRefresh] = useTransition()

  // One row per booking (a booking can span multiple resource slots).
  const bookingsList = useMemo(() => {
    const byId = new Map<
      string,
      {
        bookingId: string
        bookingNumber: string
        customerName: string | null
        customerPhone: string | null
        status: string
        source: string
        total: string
        resourceNames: string[]
        startsAt: string
        /** Null if ANY of the booking's slots is still open-ended — same
         *  "still ongoing" reading a single slot's null endsAt gets. */
        endsAt: string | null
        representative: Slot
      }
    >()
    for (const s of slots) {
      const resourceName = resources.find((r) => r.id === s.resourceId)?.name ?? ''
      const existing = byId.get(s.bookingId)
      if (!existing) {
        byId.set(s.bookingId, {
          bookingId: s.bookingId,
          bookingNumber: s.bookingNumber,
          customerName: s.customerName,
          customerPhone: s.customerPhone,
          status: s.status,
          source: s.source,
          total: s.total,
          resourceNames: [resourceName],
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          representative: s,
        })
      } else {
        if (resourceName) existing.resourceNames.push(resourceName)
        if (s.startsAt < existing.startsAt) existing.startsAt = s.startsAt
        if (existing.endsAt !== null && (s.endsAt === null || s.endsAt > existing.endsAt)) existing.endsAt = s.endsAt
      }
    }
    // Two tiers: the day's LIVE work first, everything already closed under it.
    //
    // Closed means the row needs nothing more from the floor — the session
    // finished, the customer called off, or they never arrived. Whichever it
    // was, it is not what staff are looking at the screen to find.
    //
    // Within each tier the order is still chronological, which is what a floor
    // screen actually needs — the next session to prepare for sits at the top,
    // not the latest one of the day. Sinking the closed rows rather than
    // reversing the whole list is what "recent at the top" means here: this is
    // a single-day view, so "recent" is the work still ahead, not the newest
    // clock time.
    //
    // One tier for all three rather than three tiers: a cancelled booking and a
    // completed one are equally done, and ranking them against each other would
    // be inventing a priority nobody asked for. They stay in time order among
    // themselves, so the day still reads as a day.
    const CLOSED_STATUSES = new Set(['completed', 'cancelled', 'no_show'])
    const finished = (status: string) => (CLOSED_STATUSES.has(status) ? 1 : 0)
    return [...byId.values()].sort(
      (a, b) =>
        finished(a.status) - finished(b.status) || a.startsAt.localeCompare(b.startsAt),
    )
  }, [slots, resources])

  // M26 #5: a live, pre-bill "Part paid" signal for a reserved booking whose
  // cash advance (M26 #1/#4) already falls short of its own known total.
  // Reads bookingActiveSlotTotal directly (the server's own booking-wide
  // sum of active slot_total — lib/booking/data.ts's listDayBookings) rather
  // than summing slotTotal off whatever slots happen to overlap the
  // currently-viewed day: a booking can span multiple resources/days
  // (createBookingCore only rejects overlaps on the SAME resource), so
  // summing here would under-count it on every day but the "biggest" one.
  // Same figure unbilledAdvanceCheck (lib/booking/service.ts) uses for the
  // completion gate, so the two can never disagree about what "short"
  // means. advance_paid/bookingActiveSlotTotal are both repeated identically
  // on every slot of a booking (same as deposit/total above) — '0.00' for
  // every non-gaming_cafe tenant, so this is already a no-op there without a
  // separate industry check. Only ever consulted for a booking with NO live
  // invoice (paymentStates absent) — see its one call site below, which
  // defers entirely to the real ledger-driven badge otherwise.
  const advanceGapByBooking = useMemo(() => {
    const gaps: Record<string, number> = {}
    for (const s of slots) {
      const gap = advanceGapOf(s)
      if (gap !== undefined) gaps[s.bookingId] = gap
    }
    return gaps
  }, [slots])

  const bookingStats = useMemo(() => {
    const total = bookingsList.length
    const confirmed = bookingsList.filter((b) => b.status === 'confirmed').length
    const checkedIn = bookingsList.filter((b) => b.status === 'checked_in').length
    const completed = bookingsList.filter((b) => b.status === 'completed').length
    return { total, confirmed, checkedIn, completed }
  }, [bookingsList])

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase()
    return bookingsList.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false
      if (q) {
        const haystack = `${b.bookingNumber} ${b.customerName ?? ''} ${b.customerPhone ?? ''}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [bookingsList, search, statusFilter])

  // Client-side paging: every booking of the day is already loaded, so slice it
  // here. Back to page 1 whenever the filters or the day change what is listed.
  useEffect(() => {
    setTablePage(1)
  }, [search, statusFilter, date])
  const tablePageCount = Math.max(1, Math.ceil(filteredBookings.length / tablePageSize))
  const currentTablePage = Math.min(tablePage, tablePageCount)
  const pagedBookings = useMemo(
    () => filteredBookings.slice((currentTablePage - 1) * tablePageSize, currentTablePage * tablePageSize),
    [filteredBookings, currentTablePage, tablePageSize],
  )

  const span = Math.max(60, closeMin - openMin)
  /** Convert a minute-of-day into a left-offset percentage across the timeline's open/close span. */
  const pct = (min: number) => ((clamp(min) - openMin) / span) * 100
  function clamp(min: number) {
    return Math.min(closeMin, Math.max(openMin, min))
  }

  // Midnight of the displayed day, as an instant. Slots are positioned
  // RELATIVE to it, so one that began yesterday comes out negative and one
  // running past midnight comes out over 1440 — clamp() then pins each to the
  // edge of the day's window. Using minutes-of-day instead would put a booking
  // that started at 22:00 yesterday at the far RIGHT of today's timeline,
  // which is exactly backwards.
  // The project's own zone helper, the same one the booking wizard
  // (components/bookings/new) uses to turn a picked time into an instant —
  // no second conversion to get subtly wrong.
  const dayStartMs = useMemo(
    () => zonedTimeToUtc(date, '00:00', timeZone).getTime(),
    [date, timeZone],
  )

  /** Minutes from the start of the displayed day; may be < 0 or > 1440. */
  const minutesIntoDay = (iso: string) => (new Date(iso).getTime() - dayStartMs) / 60_000

  // The moving right edge for an open-tab walk-in's bar (null endsAt) — it
  // has no committed end yet, so it's drawn from its start to "now" instead
  // of a fixed time. A snapshot at render time, not a ticking clock — no
  // setInterval, nothing re-renders this component just to advance it. But
  // it must NOT be memoized against dayStartMs (CodeRabbit review): hitting
  // Refresh on the SAME date re-renders this component without changing
  // dayStartMs, and a memo keyed only on that would keep returning the
  // instant from whenever dayStartMs last changed — the open-tab edge would
  // silently stop advancing even though the page just refreshed. This is
  // cheap enough (one subtraction) that memoizing it buys nothing anyway.
  const nowMinutes = (Date.now() - dayStartMs) / 60_000

  const firstHour = Math.floor(openMin / 60)
  const lastHour = Math.ceil(closeMin / 60)
  const hourTicks: number[] = []
  for (let h = firstHour; h <= lastHour; h++) hourTicks.push(h)

  /**
   * The full-page booking wizard (M21 #3) replaces what used to be an
   * in-place modal — clicking a resource type's timeline row still presets
   * that type, now via a query param instead of local state, and forces the
   * Future tab open since picking a spot on the calendar only ever means a
   * future booking, never a walk-in.
   *
   * `resourceId` is set when the click landed on a specific device's row
   * (rather than the generic "New booking" button) — the wizard then locks
   * the flow to that exact unit instead of auto-assigning a free one of its
   * type (FutureWizard's `lockedResource`).
   */
  function newBookingHref(resourceTypeId?: string, resourceId?: string): string {
    const params = new URLSearchParams({ date })
    if (resourceTypeId) {
      params.set('resourceTypeId', resourceTypeId)
      params.set('tab', 'future')
    }
    if (resourceId) params.set('resourceId', resourceId)
    return `/dashboard/bookings/new?${params.toString()}`
  }

  function paymentCell(bookingId: string) {
                          const p = paymentStates[bookingId]
                          // M26 #5: only ever consulted when there is NO live
                          // invoice — the moment one exists, `p` is truthy and
                          // this live estimate is never even read, so the two
                          // signals can't compete on the same booking.
                          const advanceGap = !p ? advanceGapByBooking[bookingId] : undefined
                          const key = p?.status ?? (advanceGap ? 'partially_paid' : 'unbilled')
                          return (
                            <div className="flex flex-col gap-0.5">
                              <span
                                className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-sm font-medium ${
                                  PAYMENT_BADGE[key]
                                }`}
                              >
                                {PAYMENT_LABELS[key]}
                              </span>
                              {/* What went back, or what is still owed — a
                                  part-paid bill should say how much rather
                                  than just "part paid". */}
                              {p && p.refunded > 0 ? (
                                <span className="text-xs text-muted-foreground">
                                  {formatMoney(p.refunded, currency)} refunded
                                </span>
                              ) : p && p.status !== 'paid' ? (
                                <span className="text-xs text-muted-foreground">
                                  {formatMoney(p.balance, currency)} due
                                </span>
                              ) : advanceGap ? (
                                <span className="text-xs text-muted-foreground">
                                  {formatMoney(advanceGap, currency)} due (est.)
                                </span>
                              ) : null}
                            </div>
                          )
                          }

  return (
    <div className="px-4 py-4 sm:px-6 sm:py-6">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Bookings</h1>
          <p className="text-sm text-muted-foreground">
            {branchName} · {prettyDate(date, timeZone)}
            {date === today && ' · Today'}
            {closed && ' · Closed'}
          </p>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Every booking for the day, by resource and time. Use the arrows or the date picker to look at another day.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/dashboard/bookings?date=${prevDate}`} className="rounded-md border p-2 hover:bg-muted" aria-label="Previous day">
            <ChevronLeft size={16} />
          </Link>
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && router.push(`/dashboard/bookings?date=${e.target.value}`)}
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-base outline-none focus:ring-2 focus:ring-ring sm:flex-none"
          />
          <Link href={`/dashboard/bookings?date=${nextDate}`} className="rounded-md border p-2 hover:bg-muted" aria-label="Next day">
            <ChevronRight size={16} />
          </Link>
          <button
            onClick={() => startRefresh(() => router.refresh())}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-md border border-transparent bg-accent px-3 py-2 text-base font-medium text-accent-foreground transition hover:bg-accent/70 disabled:opacity-50"
            aria-label="Refresh bookings"
            title="Refresh"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
          {resources.length === 0 ? (
            <button
              disabled
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-base font-medium text-primary-foreground opacity-50"
            >
              <Plus size={16} /> New booking
            </button>
          ) : (
            <Link
              href={newBookingHref()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-base font-medium text-primary-foreground transition hover:opacity-90"
            >
              <Plus size={16} /> New booking
            </Link>
          )}
          {counterButton}
          {canRecordBackdated && (
            <Link
              href="/dashboard/bookings/backdated"
              className="inline-flex items-center gap-1.5 rounded-md border border-transparent bg-accent px-3 py-2 text-base font-medium text-accent-foreground transition hover:bg-accent/70"
            >
              <History size={16} /> Record past booking
            </Link>
          )}
          {showFoodOrdering && (
            <button
              onClick={() => setOrderDialog({})}
              disabled={menuItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-transparent bg-accent px-3 py-2 text-base font-medium text-accent-foreground transition hover:bg-accent/70 disabled:opacity-50"
            >
              <ShoppingBag size={16} /> Take order
            </button>
          )}
        </div>
      </div>

      <RangePresetBar active={activeRange} todayActive={!activeRange && !hasExplicitDate && date === today} />
      {counterSales}

      {/* view tabs */}
      <div className="mt-5 flex gap-5 overflow-x-auto border-b border-border">
        <ViewTab active={view === 'timeline'} onClick={() => setView('timeline')}>
          Timeline
        </ViewTab>
        <ViewTab active={view === 'bookings'} onClick={() => setView('bookings')}>
          Bookings
        </ViewTab>
      </div>

      {/* timeline board */}
      {view === 'timeline' && (resources.length === 0 ? (
        <div className="mt-10 rounded-lg border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">
            No bookable resources yet.{' '}
            <Link href="/dashboard/settings/resources/units" className="font-medium text-foreground underline">
              Add resources
            </Link>{' '}
            to start taking bookings.
          </p>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <div className="min-w-[680px]">
            {/* time axis */}
            <div className="flex">
              <div className="w-28 shrink-0 sm:w-36" />
              <div className="relative h-6 flex-1">
                {hourTicks.map((h) => (
                  <span
                    key={h}
                    className={`absolute whitespace-nowrap text-xs text-muted-foreground ${
                      // The closing hour sits on the right edge: centre it there and half of it
                      // hangs outside the board, so right-align that one label instead.
                      h === lastHour ? '-translate-x-full pr-1' : '-translate-x-1/2'
                    }`}
                    style={{ left: `${pct(h * 60)}%` }}
                  >
                    {formatHour12(h)}
                  </span>
                ))}
              </div>
            </div>

            {/* resource rows */}
            {resources.map((r) => {
              // Cancelled/no-show slots are excluded here on purpose — the
              // Timeline shows what is actually occupying each resource right
              // now, and a cancelled booking has freed it. They still appear
              // in the Bookings table below (bookingsList uses every slot).
              const rowSlots = slots.filter((s) => s.resourceId === r.id && s.active)
              return (
                <div key={r.id} className="flex items-stretch border-t">
                  <div className="flex w-28 shrink-0 items-center gap-2 py-3 pr-2 sm:w-36 sm:pr-3">
                    {r.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.imageUrl} alt="" className="size-8 shrink-0 rounded-md border border-border object-cover" />
                    ) : (
                      <div className="size-8 shrink-0 rounded-md border border-dashed border-border bg-muted/40" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{r.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{r.typeName}</p>
                    </div>
                  </div>
                  <Link
                    href={newBookingHref(r.resourceTypeId, r.id)}
                    className="relative block h-16 flex-1 cursor-copy"
                    title={`Click to book ${r.name}`}
                  >
                    {/* hour gridlines */}
                    {hourTicks.map((h) => (
                      <span
                        key={h}
                        className="absolute inset-y-0 w-px bg-border"
                        style={{ left: `${pct(h * 60)}%` }}
                      />
                    ))}
                    {rowSlots.map((s) => {
                      // An open-tab walk-in (M21) has no committed end yet —
                      // its bar is drawn to "now" instead of a fixed time,
                      // and keeps growing on every refresh rather than
                      // sitting at a right edge that would misleadingly
                      // imply the session is already over.
                      const isOngoing = s.endsAt === null
                      const left = pct(minutesIntoDay(s.startsAt))
                      const right = pct(isOngoing ? nowMinutes : minutesIntoDay(s.endsAt!))
                      const width = Math.max(2, right - left)
                      // Started before today, or runs past midnight — worth
                      // saying, since the times below are the booking's own.
                      const carriedIn = minutesIntoDay(s.startsAt) < 0
                      const runsOver = !isOngoing && minutesIntoDay(s.endsAt!) > 1440
                      return (
                        <span
                          key={s.slotId}
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            setSelected(s)
                            const until = isOngoing ? 'now' : timeInZone(s.endsAt!, timeZone)
                            toast.warning(
                              `${r.name} is already booked ${timeInZone(s.startsAt, timeZone)}–${until}${
                                s.customerName ? ` for ${s.customerName}` : ''
                              }.`,
                            )
                          }}
                          className={`absolute inset-y-2 overflow-hidden rounded-md px-2 py-1 text-left text-xs shadow-sm ${
                            s.status === 'checked_in' && paymentStates[s.bookingId]
                              ? BILLED_STYLE
                              : (STATUS_STYLE[s.status] ?? 'bg-zinc-500 text-white')
                          } ${isOngoing ? 'border-r-2 border-dashed border-white/70' : ''}`}
                          style={{ left: `${left}%`, width: `${width}%` }}
                        >
                          <span className="block truncate font-medium">
                            {s.customerName || 'Walk-in'}
                          </span>
                          <span className="block truncate opacity-90">
                            {carriedIn && '↤ '}
                            {timeInZone(s.startsAt, timeZone)}–
                            {isOngoing ? (
                              <span className="inline-flex items-center gap-1">
                                <span className="inline-block size-1.5 animate-pulse rounded-full bg-white" />
                                Ongoing
                              </span>
                            ) : (
                              timeInZone(s.endsAt!, timeZone)
                            )}
                            {runsOver && ' ↦'}
                          </span>
                        </span>
                      )
                    })}
                  </Link>
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {/* bookings list */}
      {view === 'bookings' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard icon={CalendarDays} label="Total bookings" value={bookingStats.total} tint="rose" />
            <StatCard icon={Clock} label="Confirmed" value={bookingStats.confirmed} tint="mint" />
            <StatCard icon={UserCheck} label="Checked in" value={bookingStats.checkedIn} tint="mint" />
            <StatCard icon={CheckCircle2} label="Completed" value={bookingStats.completed} tint="slate" />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-full sm:basis-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={17} />
              <input
                className="w-full rounded-lg border border-border bg-background py-2.5 pl-10 pr-3 text-base shadow-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/30"
                placeholder="Search by booking #, customer or phone…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {resources.length === 0 ? (
              <button disabled className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-base font-medium opacity-50">
                <Plus size={16} /> Walk-in booking
              </button>
            ) : (
              <Link
                href={newBookingHref()}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-base font-medium transition hover:bg-muted"
              >
                <Plus size={16} /> Walk-in booking
              </Link>
            )}
          </div>

          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
            <StatusPill active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>
              All
            </StatusPill>
            {(['confirmed', 'checked_in', 'completed', 'cancelled', 'no_show'] as const).map((s) => (
              <StatusPill key={s} active={statusFilter === s} onClick={() => setStatusFilter(s)}>
                {STATUS_LABELS[s]}
              </StatusPill>
            ))}
          </div>

          {/* phone / small tablet: one card per booking */}
          <div className="space-y-3 md:hidden">
            {filteredBookings.length === 0 && (
              <EmptyState
                icon={CalendarDays}
                title={bookingsList.length === 0 ? 'No bookings for this day' : 'No bookings match your filters'}
                description={bookingsList.length === 0 ? 'Bookings made online or by your team will appear here. Use the arrows to check another day.' : 'Clear the search or filters above to see every booking for the day.'}
              />
            )}
            {pagedBookings.map((b) => (
              <div key={b.bookingId} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-muted-foreground">{b.bookingNumber}</p>
                    <p className="truncate text-base font-semibold">{b.customerName || 'Walk-in'}</p>
                    {b.customerPhone && <p className="text-sm text-muted-foreground">{b.customerPhone}</p>}
                  </div>
                  <p className="shrink-0 text-base font-semibold">
                    {formatMoney(paymentStates[b.bookingId]?.total ?? Number(b.total), currency)}
                  </p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-medium ${
                      STATUS_BADGE[b.status] ?? 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {statusText(b.status, b.representative.paymentHoldExpiresAt, timeZone)}
                  </span>
                  {b.representative.depositReviewRequired && (
                    <span className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${REFUND_REQUIRED_BADGE}`}>
                      {REFUND_REQUIRED_LABEL}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                      SOURCE_BADGE[b.source] ?? 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {SOURCE_LABELS[b.source] ?? b.source}
                  </span>
                  {b.representative.backdated && (
                    <span className="inline-flex items-center rounded-full bg-violet-600 px-2 py-0.5 text-xs font-medium text-white">
                      Entered late
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  {timeInZone(b.startsAt, timeZone)}–{b.endsAt ? timeInZone(b.endsAt, timeZone) : 'Ongoing'}
                  {b.resourceNames.length > 0 && ` · ${b.resourceNames.join(', ')}`}
                </p>
                <div className="mt-3 flex items-center justify-between gap-3">
                  {paymentCell(b.bookingId)}
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setSelected(b.representative)}
                      aria-label={`View booking ${b.bookingNumber}`}
                      title="View details"
                      className="rounded-lg border border-blue-500/40 p-2.5 text-blue-600 transition hover:bg-blue-500/10 dark:text-blue-400"
                    >
                      <Eye size={18} />
                    </button>
                    {(b.status === 'confirmed' || b.status === 'checked_in') && (
                      <Link
                        href={`/dashboard/pos/${b.bookingId}`}
                        aria-label={`Bill booking ${b.bookingNumber}`}
                        title="Bill"
                        className="rounded-lg border border-emerald-500/40 p-2.5 text-emerald-600 transition hover:bg-emerald-500/10 dark:text-emerald-400"
                      >
                        <ReceiptText size={18} />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-xl border border-border md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-base">
                <thead className="bg-muted/40 text-sm text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Booking</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Resources</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Payment</th>
                    <th className="px-4 py-3 font-medium">Total</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredBookings.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6">
                        <EmptyState
                icon={CalendarDays}
                title={bookingsList.length === 0 ? 'No bookings for this day' : 'No bookings match your filters'}
                description={bookingsList.length === 0 ? 'Bookings made online or by your team will appear here. Use the arrows to check another day.' : 'Clear the search or filters above to see every booking for the day.'}
                className="border-0 bg-transparent py-6"
              />
                      </td>
                    </tr>
                  )}
                  {pagedBookings.map((b) => (
                    <tr key={b.bookingId} className="transition hover:bg-muted/20">
                      <td className="px-4 py-3 font-medium">{b.bookingNumber}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <p className="font-medium">{b.customerName || 'Walk-in'}</p>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                              SOURCE_BADGE[b.source] ?? 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {SOURCE_LABELS[b.source] ?? b.source}
                          </span>
                          {b.representative.backdated && (
                            <span
                              title={lateEntryLabel(b.representative.bookingCreatedAt, b.startsAt, timeZone)}
                              className="inline-flex items-center rounded-full bg-violet-600 px-2 py-0.5 text-xs font-medium text-white"
                            >
                              Entered late
                            </span>
                          )}
                        </div>
                        {b.customerPhone && <p className="text-sm text-muted-foreground">{b.customerPhone}</p>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{b.resourceNames.join(', ')}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {timeInZone(b.startsAt, timeZone)}–{b.endsAt ? timeInZone(b.endsAt, timeZone) : 'Ongoing'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          title={b.status === 'cancelled' ? (b.representative.cancellationReason ?? undefined) : undefined}
                          className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-medium ${
                            STATUS_BADGE[b.status] ?? 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {statusText(b.status, b.representative.paymentHoldExpiresAt, timeZone)}
                        </span>
                        {b.representative.depositReviewRequired && (
                          <span className={`ml-1.5 inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${REFUND_REQUIRED_BADGE}`}>
                            {REFUND_REQUIRED_LABEL}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {paymentCell(b.bookingId)}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {/* Once a bill exists, the INVOICE's total is the real
                            figure — bookings.total stays '0.00' for a walk-in
                            until checkout (startWalkinCore/checkoutWalkinCore,
                            lib/booking/walkin.ts) prices the session, even
                            though a food order against it may already be
                            billed and owing. Showing 0 here next to "due" in
                            the Payment column read as broken. */}
                        {formatMoney(paymentStates[b.bookingId]?.total ?? Number(b.total), currency)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelected(b.representative)}
                            aria-label={`View booking ${b.bookingNumber}`}
                            title="View details"
                            className="rounded-lg border border-blue-500/40 p-2 text-blue-600 transition hover:bg-blue-500/10 dark:text-blue-400"
                          >
                            <Eye size={16} />
                          </button>
                          {/* Only the statuses lib/billing/invoice.ts will actually
                              bill — same gate the detail drawer's Bill link uses. */}
                          {(b.status === 'confirmed' || b.status === 'checked_in') && (
                            <Link
                              href={`/dashboard/pos/${b.bookingId}`}
                              aria-label={`Bill booking ${b.bookingNumber}`}
                              title="Bill"
                              className="rounded-lg border border-emerald-500/40 p-2 text-emerald-600 transition hover:bg-emerald-500/10 dark:text-emerald-400"
                            >
                              <ReceiptText size={16} />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <PaginationBar
            page={currentTablePage}
            pageSize={tablePageSize}
            total={filteredBookings.length}
            label="Bookings"
            onPageChange={setTablePage}
            onPageSizeChange={(n) => {
              setTablePageSize(n)
              setTablePage(1)
            }}
            className="rounded-xl border border-border bg-card px-4 py-3"
          />
        </div>
      )}

      <BookingDetailPanel
        booking={selected}
        timeZone={timeZone}
        currency={currency}
        venueName={venueName}
        depositStates={depositStates}
        paymentStates={paymentStates}
        ordersByBooking={ordersByBooking}
        canRequestVoidComp={canRequestVoidComp}
        canEditAddons={canEditAddons}
        canReschedule={canReschedule}
        showFoodOrdering={showFoodOrdering}
        addOrder={{
          disabled: menuItems.length === 0,
          onClick: (b) => setOrderDialog(b),
        }}
        onClose={() => setSelected(null)}
      />

      {/* take order (walk-in or attached to the selected booking) */}
      {orderDialog && (
        <TakeOrderDialog
          branchId={branchId}
          bookingId={orderDialog.bookingId}
          bookingLabel={orderDialog.bookingLabel}
          currency={currency}
          categories={categories}
          menuItems={menuItems}
          happyHours={happyHours}
          popularItemIds={popularItemIds}
          canToggle86={canToggle86}
          timeZone={timeZone}
          onClose={() => setOrderDialog(null)}
          onCreated={(num) => {
            setOrderDialog(null)
            toast.success(`Order ${num} created.`)
            router.refresh()
          }}
        />
      )}

    </div>
  )
}

function ViewTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`relative pb-3 text-sm font-medium transition ${
        active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {children}
      <span className={`absolute inset-x-0 -bottom-px h-0.5 rounded-full transition ${active ? 'bg-primary' : 'bg-transparent'}`} />
    </button>
  )
}

function StatusPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition ${
        active
          ? 'border-primary bg-primary/10 text-primary'
          : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground'
      }`}
    >
      {children}
    </button>
  )
}
