'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarDays, Check, Clock, Gamepad2, Layers, Loader2, Sparkles, Users } from 'lucide-react'
import { toast } from 'sonner'
import { getAvailableStarts, getAvailableStartsForType, getDayRangeWindow } from '@/lib/actions/availability'
import { createBooking, lookupCustomerByPhone, quoteBooking } from '@/lib/actions/bookings'
import { AddonPicker, estimateAddonTotal, type AddonSelection } from '@/components/bookings/AddonPicker'
import type { AvailableAddon } from '@/lib/booking/addons'
import { isValidPhone } from '@/lib/customers/phone'
import { formatMoney, prettyDate } from '@/lib/format'
import Link from 'next/link'
import { clampDateToWindow, dateOptions as windowDates, dayRangeError, lastBookableDate } from '@/lib/booking/horizon'
import { advanceWindowLabel, buildDurations } from '@/lib/booking/settings'
import { DatePicker } from '@/components/ui/DatePicker'
import { daysInRange } from '@/lib/booking/availability'
import {
  durationLabel,
  time12,
  SectionLabel,
  EmptyNotice,
  SLOT_MINUTES,
} from '@/components/public-booking/ResourceBookingPage'
import { AdvanceTenderEditor } from './AdvanceTenderEditor'
import { cleanAdvanceTenders, sumAdvanceTenders, type AdvanceTenderRow } from './advance-tenders'
import { StepProgress } from './StepProgress'
import {
  WizardCard,
  WizardFooter,
  WizardStepHeader,
  WizardStepPanel,
  SelectableTile,
  SetupOptionTile,
  wizardInput,
  wizardLabel,
  wizardError,
} from './wizard-ui'
import type { WizardResource } from './BookingWizard'

const STEPS = ['Devices', 'Slot', 'Customer', 'Confirm']

/** Same window and duration set the public booking site uses — this step's
 *  layout mirrors that page exactly (see components/public-booking/ResourceBookingPage.tsx). */

type ResourceTypeOption = {
  id: string
  name: string
  hourlyRate: string
  capacity: number | null
  pricingMode: string
  minPlayers: number
  includedPlayers: number
  extraPlayerRate: string | null
}
type TimeSlot = { startsAt: string; resourceId: string }
/** The whole working-day grid, taken slots included — mirrors the public
 *  resource booking page's Slot type, but carries the assigned resourceId
 *  (null when nothing of this type is free at that time). */
type GridSlot = { startsAt: string; resourceId: string | null; available: boolean }

/**
 * Future-booking wizard (M21 #3) — Devices → Slot → Customer → Confirm. Same
 * createBooking/getAvailableStartsForType/lookupCustomerByPhone logic as the
 * modal this replaces (source stays 'walk_in', matching every existing
 * staff-taken booking); only the presentation changed. The Slot step's
 * date-strip + duration/time-columns layout deliberately mirrors the public
 * booking site's ResourceTypeBookingPage (same date-card and slot-row
 * shapes), reusing its pure date helpers directly rather than a second copy.
 */
export function FutureWizard({
  branchId,
  timeZone,
  currency,
  today,
  initialDate: requestedDate,
  maxAdvanceDays,
  slotMinutes = SLOT_MINUTES,
  closedWeekdays = [],
  canChangeSettings = false,
  initialResourceTypeId,
  initialResourceId,
  resources,
  advancePaymentEnabled,
}: {
  branchId: string
  timeZone: string
  currency: string
  today: string
  /** The date from the bookings page's ?date= link; clamped into the window below. */
  initialDate: string
  /** M37 #4: the venue's advance-booking window (same single setting as the storefront). */
  maxAdvanceDays: number
  /** The venue's booking time step in minutes (0162); defaults to 30. */
  slotMinutes?: number
  /** Weekdays (0 = Sunday) the branch is closed - struck out in the long picker. */
  closedWeekdays?: number[]
  /** Managers get a link to Settings -> Hours beside the limit hint. */
  canChangeSettings?: boolean
  initialResourceTypeId?: string
  /** Set when the wizard was opened from a specific device's row on the
   *  Timeline (BookingsView) rather than the generic "New booking" button —
   *  locks the flow to that exact unit instead of the usual
   *  auto-assign-a-free-unit-of-this-type behaviour, and the Slot step reads
   *  ITS OWN availability rather than the type's. */
  initialResourceId?: string
  resources: WizardResource[]
  /** M26 #4: "amount collected now" — gaming_cafe only. createBookingCore
   *  re-checks the tenant's industry itself regardless of this prop. */
  advancePaymentEnabled: boolean
}) {
  const router = useRouter()
  const [step, setStep] = useState(0)

  const resourceTypes = useMemo(() => {
    const byType = new Map<string, ResourceTypeOption>()
    for (const r of resources) {
      if (!byType.has(r.resourceTypeId)) {
        byType.set(r.resourceTypeId, {
          id: r.resourceTypeId,
          name: r.typeName,
          hourlyRate: r.hourlyRate,
          capacity: r.capacity,
          pricingMode: r.pricingMode,
          minPlayers: r.minPlayers,
          includedPlayers: r.includedPlayers,
          extraPlayerRate: r.extraPlayerRate,
        })
      }
    }
    return [...byType.values()]
  }, [resources])

  // Computed once — a resourceId arrives once, from the URL that opened this
  // page, and never changes underneath the wizard.
  const [lockedResource] = useState(() => resources.find((r) => r.id === initialResourceId))

  const [resourceTypeId, setResourceTypeId] = useState(
    lockedResource
      ? lockedResource.resourceTypeId
      : initialResourceTypeId && resourceTypes.some((t) => t.id === initialResourceTypeId)
        ? initialResourceTypeId
        : (resourceTypes[0]?.id ?? ''),
  )
  const selectedType = resourceTypes.find((t) => t.id === resourceTypeId)
  const isPerHead = selectedType?.pricingMode === 'per_head'
  // M29 #4: a per_resource board with an extra-player rate also takes a
  // player count (bills base + extra players × rate — see
  // lib/booking/service.ts:priceBookingSlots). Re-checks the mode, like the
  // server does, so a per_head type never reads as a board.
  const hasSurcharge = selectedType?.pricingMode === 'per_resource' && selectedType.extraPlayerRate != null
  const takesPlayers = isPerHead || hasSurcharge
  const minHeadCount = isPerHead ? (selectedType?.minPlayers ?? 1) : 1
  const defaultHeadCount = isPerHead ? (selectedType?.minPlayers ?? 1) : (selectedType?.includedPlayers ?? 1)

  // M27 #4: starts at the type's flat weekday rate (the same figure the
  // device picker quotes before any date is picked), then follows whatever
  // getAvailableStarts/getAvailableStartsForType resolves for the SELECTED
  // date (weekday, weekend, or a holiday rate) once that fetch lands below —
  // same pattern the public booking pages already use for this exact reason
  // (M22 #4, components/public-booking/ResourceBookingPage.tsx/
  // ResourceTypeBookingPage.tsx), so priceFor's duration-list estimate can
  // never drift from what quoteBooking/createBooking actually charge once a
  // date is picked. Reset on type change so switching devices doesn't carry
  // a stale rate over — same "reset on resourceTypeId change" discipline
  // headCount below already follows.
  const [hourlyRate, setHourlyRate] = useState(Number(selectedType?.hourlyRate ?? 0))
  // M29 #4: the per-extra-player hourly rate — starts at the weekday figure,
  // then follows the day-resolved `extraRate` the availability fetch returns
  // (weekend/weekday by the selected date; a holiday only replaces the base).
  const [extraRate, setExtraRate] = useState(Number(selectedType?.extraPlayerRate ?? 0))
  useEffect(() => {
    setHourlyRate(Number(selectedType?.hourlyRate ?? 0))
    setExtraRate(Number(selectedType?.extraPlayerRate ?? 0))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceTypeId])

  // M21 per-head #4: player count for a per_head device — defaults to the
  // type's min_players, and resets to it whenever the selected type changes
  // (switching device types mid-flow shouldn't carry a stale count over from
  // a different type's minimum). No max cap, per the design doc.
  const [headCount, setHeadCount] = useState(defaultHeadCount)
  useEffect(() => {
    setHeadCount(defaultHeadCount)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceTypeId])

  // M30 #5: advance tenders collected upfront — gaming_cafe only
  // (advancePaymentEnabled above). Starts with no rows: nothing collected is
  // the default. What is sent and what the running total shows both come from
  // cleanAdvanceTenders(advanceRows), so they cannot disagree.
  const [advanceRows, setAdvanceRows] = useState<AdvanceTenderRow[]>([])
  const advanceTenders = advancePaymentEnabled ? cleanAdvanceTenders(advanceRows) : []

  // M24 #4: setups live on individual physical units (resources), not on the
  // type itself — a type-level pick alone can't show them, since which unit
  // ends up assigned is normally decided later (see getAvailableStartsForType
  // below). If ANY unit of the selected type has setups, the wizard must
  // pin down a SPECIFIC unit before it can offer them.
  const unitsOfSelectedType = useMemo(
    () => resources.filter((r) => r.resourceTypeId === resourceTypeId),
    [resources, resourceTypeId],
  )
  const typeHasSetups = useMemo(() => unitsOfSelectedType.some((r) => r.setups.length > 0), [unitsOfSelectedType])

  // The in-wizard unit choice (only ever shown/used when typeHasSetups and
  // there's more than one candidate unit) — reset whenever the type changes,
  // same reasoning as headCount above.
  const [pickedUnitId, setPickedUnitId] = useState<string | null>(null)
  useEffect(() => {
    setPickedUnitId(null)
  }, [resourceTypeId])

  // A single unit of a setup-bearing type never needs its own picker tile —
  // it's the only candidate there is.
  const effectiveUnitId =
    lockedResource?.id ??
    (typeHasSetups && unitsOfSelectedType.length === 1 ? unitsOfSelectedType[0].id : pickedUnitId)
  const activeUnit = resources.find((r) => r.id === effectiveUnitId) ?? lockedResource
  // The physical resource this booking will actually reserve, once known —
  // the Slot step's availability query and the final createBooking call both
  // need to be scoped to this, rather than to the whole type.
  const pinnedResourceId = lockedResource?.id ?? effectiveUnitId ?? null

  // Chosen setup, if any — null means "no setup, base rate", the only option
  // that existed before M24. Reset whenever the pinned unit changes, since a
  // setup belongs to exactly one physical resource.
  const [setupId, setSetupId] = useState<string | null>(null)
  useEffect(() => {
    setSetupId(null)
  }, [pinnedResourceId])
  const activeSetup = activeUnit?.setups.find((s) => s.id === setupId) ?? null
  const isDayRateSetup = activeSetup?.rateUnit === 'day'

  // Numbered sub-steps for the Devices step's picker stack (device type ->
  // choose a set -> setup) — only the sections that actually render get a
  // number, so a type with no setups still just shows "1".
  const showChooseSet = !lockedResource && typeHasSetups && unitsOfSelectedType.length > 1
  const showSetupPicker = Boolean(activeUnit) && (activeUnit?.setups.length ?? 0) > 0
  const deviceStepNum = 1
  const chooseSetStepNum = showChooseSet ? deviceStepNum + 1 : null
  const setupStepNum = showSetupPicker ? (chooseSetStepNum ?? deviceStepNum) + 1 : null

  const priceFor = (minutes: number) => {
    // M29 #4: a board's combined hourly rate mirrors priceBookingSlots —
    // base + max(0, players − included) × extra rate. This duration list is
    // still a flat, start-time-blind estimate (no happy hour); the real quote
    // below is the server's own priceBookingSlots.
    const boardRate = hasSurcharge
      ? hourlyRate + Math.max(0, headCount - (selectedType?.includedPlayers ?? 1)) * extraRate
      : hourlyRate
    const rate = activeSetup?.rateUnit === 'hour' ? Number(activeSetup.rate) : isPerHead ? hourlyRate * headCount : boardRate
    return (rate * minutes) / 60
  }

  const dateOptions = useMemo(() => windowDates(today, maxAdvanceDays), [today, maxAdvanceDays])
  const durations = useMemo(() => buildDurations(slotMinutes), [slotMinutes])
  const lastDate = lastBookableDate(today, maxAdvanceDays)
  // A ?date= outside the window (past, junk or beyond) is pulled in with a notice rather than erroring.
  const clampedStart = useMemo(
    () => clampDateToWindow(requestedDate, today, maxAdvanceDays),
    [requestedDate, today, maxAdvanceDays],
  )
  const initialDate = clampedStart.date
  const [dateNotice, setDateNotice] = useState<string | null>(
    !clampedStart.clamped
      ? null
      : clampedStart.reason === 'beyond'
        ? `That date is outside the booking window (up to ${prettyDate(lastDate, timeZone)}), so we picked ${prettyDate(initialDate, timeZone)} instead.`
        : `That date isn't available, so we picked ${prettyDate(initialDate, timeZone)} instead.`,
  )
  const [date, setDate] = useState(initialDate)
  const [duration, setDuration] = useState(60)
  const [slots, setSlots] = useState<GridSlot[] | null>(null)
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [slotsError, setSlotsError] = useState<string | null>(null)
  const [isClosed, setIsClosed] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null)
  // Slots already in the past (only relevant for today) are dropped rather
  // than shown disabled — same rule the public resource booking page uses.
  const visibleSlots = slots ? slots.filter((s) => new Date(s.startsAt).getTime() >= Date.now()) : null

  // Times reload automatically for whichever type/date/duration is current —
  // same auto-refetch the public booking page uses, no explicit "find times"
  // click. A fresh fetch invalidates any previously picked slot.
  useEffect(() => {
    if (!resourceTypeId || isDayRateSetup) return
    let cancelled = false
    setSelectedSlot(null)
    setSlotsError(null)
    setSlots(null)
    setIsClosed(false)
    setSlotsLoading(true)
    // Pinned to one unit (via the Timeline's lockedResource, or the M24 #4
    // "choose a set" picker): read ITS OWN availability, not the type's —
    // otherwise a start time free on some OTHER unit of the type would show
    // as free here too, and booking it would silently reassign the customer
    // to a different device than the one they picked.
    if (pinnedResourceId) {
      const resourceId = pinnedResourceId
      getAvailableStarts({ branchId, resourceId, date, durationMinutes: duration }).then((r) => {
        if (cancelled) return
        setSlotsLoading(false)
        if (r.error) {
          setSlotsError(r.error)
          setSlots([])
          setIsClosed(false)
          return
        }
        // The whole working day, taken times included — shown disabled
        // rather than dropped, same as the public resource booking page.
        const availableSet = new Set(r.starts ?? [])
        const grid = (r.allStarts ?? []).map((startsAt) => ({
          startsAt,
          resourceId: availableSet.has(startsAt) ? resourceId : null,
          available: availableSet.has(startsAt),
        }))
        setSlots(grid)
        setIsClosed(Boolean(r.isClosed))
        if (r.rate !== undefined) setHourlyRate(Number(r.rate))
        if (r.extraRate !== undefined) setExtraRate(Number(r.extraRate))
      })
      return () => {
        cancelled = true
      }
    }
    getAvailableStartsForType({ branchId, resourceTypeId, date, durationMinutes: duration }).then((r) => {
      if (cancelled) return
      setSlotsLoading(false)
      if (r.error) {
        setSlotsError(r.error)
        setSlots([])
        setIsClosed(false)
        return
      }
      // The whole working day, taken times included — shown disabled rather
      // than dropped, same as the public resource booking page.
      const availableByStart = new Map((r.starts ?? []).map((s) => [s.startsAt, s.resourceId]))
      const grid = (r.allStarts ?? []).map((startsAt) => ({
        startsAt,
        resourceId: availableByStart.get(startsAt) ?? null,
        available: availableByStart.has(startsAt),
      }))
      setSlots(grid)
      setIsClosed(Boolean(r.isClosed))
      if (r.rate !== undefined) setHourlyRate(Number(r.rate))
      if (r.extraRate !== undefined) setExtraRate(Number(r.extraRate))
    })
    return () => {
      cancelled = true
    }
  }, [branchId, resourceTypeId, date, duration, pinnedResourceId, isDayRateSetup])

  // M24 #4: date range for a per-day setup — two plain dates; the exact
  // "D1 open -> Dn close" instants (and a soft conflict check against this
  // resource's existing bookings) are resolved server-side via
  // getDayRangeWindow so all business-hours/timezone math (including
  // open24h) stays in one place, same discipline the hourly picker above
  // already follows.
  const [rangeStart, setRangeStart] = useState(initialDate)
  const [rangeEnd, setRangeEnd] = useState(initialDate)
  const [rangeWindow, setRangeWindow] = useState<{ startsAt: string; endsAt: string } | null>(null)
  const [rangeLoading, setRangeLoading] = useState(false)
  const [rangeError, setRangeError] = useState<string | null>(null)
  const [rangeConflict, setRangeConflict] = useState(false)

  // Switching to a (possibly different) per-day setup shouldn't carry over a
  // stale range from whatever was picked before.
  useEffect(() => {
    if (isDayRateSetup) {
      setRangeStart(initialDate)
      setRangeEnd(initialDate)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupId])

  useEffect(() => {
    if (!isDayRateSetup || !pinnedResourceId) {
      setRangeWindow(null)
      setRangeError(null)
      setRangeConflict(false)
      setRangeLoading(false)
      return
    }
    // Reversed, longer than 31 days, or past the booking window.
    const badRange = dayRangeError(rangeStart, rangeEnd, today, maxAdvanceDays)
    if (badRange) {
      setRangeWindow(null)
      setRangeError(badRange)
      setRangeConflict(false)
      setRangeLoading(false)
      return
    }
    let cancelled = false
    setRangeLoading(true)
    setRangeError(null)
    getDayRangeWindow({ branchId, resourceId: pinnedResourceId, startDate: rangeStart, endDate: rangeEnd }).then((r) => {
      if (cancelled) return
      setRangeLoading(false)
      if (r.error || !r.startsAt || !r.endsAt) {
        setRangeError(r.error ?? 'Could not resolve this date range.')
        setRangeWindow(null)
        setRangeConflict(false)
        return
      }
      setRangeWindow({ startsAt: r.startsAt, endsAt: r.endsAt })
      setRangeConflict(Boolean(r.conflict))
    })
    return () => {
      cancelled = true
    }
  }, [isDayRateSetup, pinnedResourceId, branchId, rangeStart, rangeEnd, today, maxAdvanceDays])

  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [phoneTouched, setPhoneTouched] = useState(false)
  const [checkingPhone, setCheckingPhone] = useState(false)
  const [phoneChecked, setPhoneChecked] = useState(false)
  const [existingCustomerName, setExistingCustomerName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Set when the server refused the time for the venue's hours/grid AND the
  // signed-in user is a manager/owner who may override it with a reason.
  const [canOverrideGrid, setCanOverrideGrid] = useState(false)
  const [gridReason, setGridReason] = useState('')
  // Plain state, not useTransition — router.push() called from inside a
  // startTransition's async callback (after an await) was silently getting
  // dropped: React ends OUR transition the moment this callback returns,
  // and that re-render appears to abort the navigation transition
  // router.push() had just started, so the URL never actually changed even
  // though createBooking had already succeeded. Keeping "is this submitting"
  // as ordinary state sidesteps the interaction entirely.
  const [pending, setPending] = useState(false)

  // Keyed on whether a NAME is known, not on whether a customer row exists —
  // customers.name is nullable, so a returning customer can be found with no
  // name at all (see scripts/test-walkin-booking.ts for the regression this
  // guards against).
  const needsName = phoneChecked && !checkingPhone && !existingCustomerName

  useEffect(() => {
    setPhoneChecked(false)
    setExistingCustomerName(null)
    setCheckingPhone(false)
    if (!isValidPhone(customerPhone)) return
    let cancelled = false
    setCheckingPhone(true)
    lookupCustomerByPhone(customerPhone)
      .then((r) => {
        if (cancelled) return
        setCheckingPhone(false)
        setPhoneChecked(true)
        const known = r.found ? (r.name ?? '').trim() : ''
        setExistingCustomerName(known || null)
        setCustomerName(known)
      })
      .catch(() => {
        if (cancelled) return
        setCheckingPhone(false)
        setPhoneChecked(true)
        setExistingCustomerName(null)
      })
    return () => {
      cancelled = true
    }
  }, [customerPhone])

  const nameError = needsName && nameTouched && !customerName.trim() ? 'Customer name is required.' : null
  const phoneError =
    phoneTouched && !customerPhone.trim()
      ? 'Phone number is required.'
      : customerPhone.trim() && !isValidPhone(customerPhone)
        ? 'Enter a valid 10-digit phone number.'
        : null

  const endsAtIso = selectedSlot ? new Date(new Date(selectedSlot.startsAt).getTime() + duration * 60_000).toISOString() : null

  // M24 #4: the resource+window a quote/booking will actually price — either
  // the picked hourly slot, or the resolved per-day range, whichever this
  // setup's rate_unit calls for.
  const quoteWindow = isDayRateSetup
    ? rangeWindow && pinnedResourceId
      ? { resourceId: pinnedResourceId, startsAt: rangeWindow.startsAt, endsAt: rangeWindow.endsAt }
      : null
    : selectedSlot && endsAtIso
      ? { resourceId: selectedSlot.resourceId, startsAt: selectedSlot.startsAt, endsAt: endsAtIso }
      : null
  // Whether the Slot step has a complete, non-conflicting selection to move
  // on from — replaces the old bare `!selectedSlot` check now that a per-day
  // setup has its own, entirely different notion of "selected".
  const hasSelection = isDayRateSetup
    ? Boolean(rangeWindow) && !rangeConflict && Boolean(pinnedResourceId)
    : Boolean(selectedSlot)

  // Happy hours #2 / M24 #4: the live, server-computed quote for the current
  // selection — the exact same priceBookingSlots call createBooking itself
  // makes (day rate -> happy-hour discount per segment -> x players, OR a
  // setup's flat hourly/day rate — see lib/booking/service.ts), so the
  // amount shown here can never drift from what gets charged. priceFor()
  // above (the pre-slot duration list) stays a flat client-side estimate —
  // it has no specific start time yet (and knows nothing about a setup's own
  // rate), so it can never be quote-accurate anyway; this quote only covers
  // the two screens that show a REAL, about-to-be-booked total (the Slot-
  // step summary and Confirm).
  const [quote, setQuote] = useState<{ total: number } | null>(null)
  // M33: optional rented add-ons for the booked unit (picked on Confirm). The
  // estimate is display-only — createBookingCore re-prices and re-checks stock.
  const [addonSel, setAddonSel] = useState<AddonSelection[]>([])
  const [addonAvail, setAddonAvail] = useState<AvailableAddon[]>([])
  const addonEstimate = quoteWindow
    ? estimateAddonTotal(addonSel, addonAvail, quoteWindow.startsAt, quoteWindow.endsAt)
    : 0
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState<string | null>(null)

  useEffect(() => {
    if (!quoteWindow || (isDayRateSetup && rangeConflict)) {
      setQuote(null)
      setQuoteError(null)
      setQuoteLoading(false)
      return
    }
    let cancelled = false
    setQuoteLoading(true)
    setQuoteError(null)
    setQuote(null)
    quoteBooking({
      branchId,
      resourceId: quoteWindow.resourceId,
      startsAt: quoteWindow.startsAt,
      endsAt: quoteWindow.endsAt,
      headCount: takesPlayers ? headCount : undefined,
      setupId: setupId ?? undefined,
    }).then((r) => {
      if (cancelled) return
      setQuoteLoading(false)
      if (r.error || r.total === undefined) {
        setQuoteError(r.error ?? 'Could not price this booking.')
        setQuote(null)
        return
      }
      setQuote({ total: r.total })
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    branchId,
    quoteWindow?.resourceId,
    quoteWindow?.startsAt,
    quoteWindow?.endsAt,
    headCount,
    takesPlayers,
    setupId,
    isDayRateSetup,
    rangeConflict,
  ])

/** Validates the customer fields and advances to the Confirm step, without
   *  creating anything yet — the actual createBooking call only happens from
   *  Confirm's own button. */
  function continueFromCustomer() {
    setError(null)
    setPhoneTouched(true)
    setNameTouched(true)
    if (!customerPhone.trim() || !isValidPhone(customerPhone)) {
      setError('Enter a valid 10-digit phone number.')
      return
    }
    if (checkingPhone) {
      setError('Still checking that phone number — try again in a moment.')
      return
    }
    if (needsName && !customerName.trim()) {
      setError('Customer name is required.')
      return
    }
    setStep(3)
  }

  async function submit() {
    setError(null)
    if (!quoteWindow || (isDayRateSetup && rangeConflict)) {
      setError(isDayRateSetup ? 'Pick a valid, available date range first.' : 'Pick a start time first.')
      setStep(1)
      return
    }
    if (!customerPhone.trim() || !isValidPhone(customerPhone)) {
      setError('Enter a valid 10-digit phone number.')
      setStep(2)
      return
    }
    if (needsName && !customerName.trim()) {
      setError('Customer name is required.')
      setStep(2)
      return
    }
    setPending(true)
    try {
      const r = await createBooking({
        branchId,
        source: 'walk_in',
        customerName,
        customerPhone,
        slots: [
          {
            resourceId: quoteWindow.resourceId,
            startsAt: quoteWindow.startsAt,
            endsAt: quoteWindow.endsAt,
            setupId: setupId ?? undefined,
            addons: addonSel.length > 0 ? addonSel : undefined,
          },
        ],
        headCount: takesPlayers ? headCount : undefined,
        advanceTenders,
        gridOverrideReason: canOverrideGrid && gridReason.trim() ? gridReason.trim() : undefined,
      })
      if (r.error) {
        setError(r.error)
        setCanOverrideGrid(Boolean(r.gridRefusal?.canOverride))
        setPending(false)
      } else {
        toast.success(`Booking ${r.bookingNumber} created.`)
        router.push('/dashboard/bookings')
      }
    } catch {
      // The server action itself rejected (network drop, deploy mismatch) —
      // distinct from r.error, which is a normal in-band failure. Without
      // this the button stayed disabled forever since setPending(false)
      // above never ran.
      setError('Something went wrong — check your connection and try again.')
      setPending(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="mx-auto max-w-3xl">
        <StepProgress steps={STEPS} current={step} />
      </div>

      <WizardCard>
        {step === 0 && (
          <div>
          <div className="space-y-6">
            <WizardStepPanel>
              {lockedResource ? (
                <>
                  <WizardStepHeader
                    step={deviceStepNum}
                    icon={<Gamepad2 size={15} className="text-primary" />}
                    title="Device"
                    subtitle="Picked from the Timeline — booking this exact unit."
                  />
                  {/* Same tile shape/size as the type-picker grid below — just
                      one card, permanently "selected", nothing to click. */}
                  <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                    <div className="relative flex flex-col items-start gap-2 rounded-lg border border-primary bg-accent/40 p-4 text-left ring-1 ring-primary">
                      <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <Gamepad2 size={18} />
                      </span>
                      <span className="text-sm font-semibold text-foreground">{lockedResource.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {lockedResource.typeName} · {formatMoney(Number(lockedResource.hourlyRate), currency)} /{' '}
                        {lockedResource.pricingMode === 'per_head' ? 'player / hr' : 'hr'}
                      </span>
                      <span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <svg viewBox="0 0 20 20" fill="currentColor" className="size-3">
                          <path
                            fillRule="evenodd"
                            d="M16.704 5.29a1 1 0 010 1.415l-7.5 7.5a1 1 0 01-1.415 0l-3.5-3.5a1 1 0 111.415-1.414L8.5 12.086l6.79-6.796a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <WizardStepHeader
                    step={deviceStepNum}
                    icon={<Gamepad2 size={15} className="text-primary" />}
                    title="Which device?"
                    subtitle="A free unit of this type is assigned automatically."
                  />

                  {resourceTypes.length === 0 ? (
                    <p className="mt-5 py-8 text-center text-sm text-muted-foreground">No resource types configured yet.</p>
                  ) : (
                    <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                      {resourceTypes.map((t) => (
                        <SelectableTile
                          key={t.id}
                          selected={resourceTypeId === t.id}
                          onClick={() => setResourceTypeId(t.id)}
                          icon={<Gamepad2 size={18} />}
                          title={t.name}
                          subtitle={`${formatMoney(Number(t.hourlyRate), currency)} / ${t.pricingMode === 'per_head' ? 'player / hr' : 'hr'}`}
                          badge={
                            t.capacity != null ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                <Users size={12} /> Up to {t.capacity}
                              </span>
                            ) : undefined
                          }
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </WizardStepPanel>

            {showChooseSet && (
              <WizardStepPanel>
                <WizardStepHeader
                  step={chooseSetStepNum!}
                  icon={<Layers size={15} className="text-primary" />}
                  title="Choose a set"
                  subtitle="This type has more than one room available — pick the one you want to book."
                />
                <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                  {unitsOfSelectedType.map((u) => (
                    <SelectableTile
                      key={u.id}
                      selected={pickedUnitId === u.id}
                      onClick={() => setPickedUnitId(u.id)}
                      icon={<Layers size={18} />}
                      title={u.name}
                      badge={
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            u.setups.length > 0 ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {u.setups.length > 0 ? `${u.setups.length} setup${u.setups.length === 1 ? '' : 's'}` : 'Standard rate only'}
                        </span>
                      }
                    />
                  ))}
                </div>
              </WizardStepPanel>
            )}

            {showSetupPicker && (
              <WizardStepPanel>
                <WizardStepHeader
                  step={setupStepNum!}
                  icon={<Sparkles size={15} className="text-primary" />}
                  title="Choose a setup"
                  subtitle={`Optional — pick a ready-made setup for ${activeUnit!.name}, or continue with the standard rate.`}
                />
                <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                  <SetupOptionTile
                    selected={setupId === null}
                    onClick={() => setSetupId(null)}
                    title="Standard rate"
                    price={formatMoney(Number(activeUnit!.hourlyRate), currency)}
                    unit={activeUnit!.pricingMode === 'per_head' ? 'player / hr' : 'hr'}
                    isBaseRate
                  />
                  {activeUnit!.setups.map((s) => (
                    <SetupOptionTile
                      key={s.id}
                      selected={setupId === s.id}
                      onClick={() => setSetupId(s.id)}
                      title={s.name}
                      price={formatMoney(s.rate, currency)}
                      unit={s.rateUnit === 'day' ? 'day' : 'hr'}
                    />
                  ))}
                </div>
              </WizardStepPanel>
            )}

            {takesPlayers && selectedType && (
              <div className="flex w-full max-w-md items-center justify-between gap-4 rounded-lg border border-border bg-muted/30 px-4 py-3">
                <div className="min-w-0">
                  <label className={wizardLabel}>Players</label>
                  <p className="text-xs text-muted-foreground">
                    {isPerHead
                      ? `${selectedType.name} is priced per player — minimum ${selectedType.minPlayers}.`
                      : `${selectedType.name} includes ${selectedType.includedPlayers} player${selectedType.includedPlayers === 1 ? '' : 's'} — each extra player adds ${formatMoney(extraRate, currency)} / hr.`}
                  </p>
                </div>
                <div className="inline-flex shrink-0 items-center overflow-hidden rounded-md border border-border-strong bg-card">
                  <button
                    type="button"
                    aria-label="Fewer players"
                    onClick={() => setHeadCount((h) => Math.max(minHeadCount, h - 1))}
                    disabled={headCount <= minHeadCount}
                    className="flex size-9 items-center justify-center text-base transition hover:bg-muted disabled:opacity-40"
                  >
                    −
                  </button>
                  <span className="w-10 text-center text-sm font-semibold tabular-nums text-foreground" aria-live="polite">
                    {headCount}
                  </span>
                  <button
                    type="button"
                    aria-label="More players"
                    onClick={() => setHeadCount((h) => h + 1)}
                    className="flex size-9 items-center justify-center text-base transition hover:bg-muted"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>

            <WizardFooter
              onNext={() => setStep(1)}
              nextLabel="Continue"
              nextDisabled={!resourceTypeId || (typeHasSetups && unitsOfSelectedType.length > 1 && !lockedResource && !effectiveUnitId)}
            />
          </div>
        )}

        {step === 1 && (
          <div>
            <h2 className="text-lg font-semibold">{isDayRateSetup ? 'Pick a date range' : 'Pick a date & time'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {activeSetup ? `${activeUnit?.name} · ${activeSetup.name}` : activeUnit?.name ?? selectedType?.name}
            </p>

            {isDayRateSetup ? (
              <section className="mt-5">
                <SectionLabel icon={CalendarDays}>Dates</SectionLabel>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:max-w-md sm:grid-cols-2">
                  <div>
                    <label htmlFor="future-range-start" className={wizardLabel}>
                      From
                    </label>
                    <input
                      id="future-range-start"
                      type="date"
                      className={`${wizardInput} mt-1`}
                      value={rangeStart}
                      min={today}
                      max={rangeEnd < lastDate ? rangeEnd : lastDate}
                      onChange={(e) => setRangeStart(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="future-range-end" className={wizardLabel}>
                      To
                    </label>
                    <input
                      id="future-range-end"
                      type="date"
                      className={`${wizardInput} mt-1`}
                      value={rangeEnd}
                      min={rangeStart}
                      max={lastDate}
                      onChange={(e) => setRangeEnd(e.target.value)}
                    />
                  </div>
                </div>

                {rangeLoading ? (
                  <p className="mt-3 text-sm text-muted-foreground">Checking availability…</p>
                ) : rangeError ? (
                  <EmptyNotice>{rangeError}</EmptyNotice>
                ) : rangeConflict ? (
                  <p className="mt-3 text-sm text-destructive">
                    This set already has a booking in part of this range. Choose different dates.
                  </p>
                ) : rangeWindow && activeSetup ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    {daysInRange(new Date(rangeWindow.startsAt), new Date(rangeWindow.endsAt), timeZone)} day
                    {daysInRange(new Date(rangeWindow.startsAt), new Date(rangeWindow.endsAt), timeZone) === 1 ? '' : 's'} ×{' '}
                    {formatMoney(Number(activeSetup.rate), currency)}/day
                  </p>
                ) : null}
              </section>
            ) : (
              <>
                <section className="mt-5">
                  <SectionLabel icon={CalendarDays}>Date</SectionLabel>
                  <DatePicker
                    variant="staff"
                    dates={dateOptions}
                    value={date}
                    onChange={(d) => {
                      setDate(d)
                      setDateNotice(null)
                    }}
                    closedWeekdays={closedWeekdays}
                  />
                  {dateNotice && (
                    <p role="status" className="mt-2 text-sm text-muted-foreground">
                      {dateNotice}
                    </p>
                  )}
                  {maxAdvanceDays > 7 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Bookings can be made up to {advanceWindowLabel(maxAdvanceDays)} ahead
                      {canChangeSettings && (
                        <>
                          {' '}- change in{' '}
                          <Link href="/dashboard/settings/hours" className="font-medium underline underline-offset-2">
                            Settings &rarr; Hours
                          </Link>
                        </>
                      )}
                      .
                    </p>
                  )}
                </section>

                <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <section>
                    <SectionLabel icon={Clock}>Duration</SectionLabel>
                    <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                      {durations.map((m) => {
                        const isSelected = duration === m
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDuration(m)}
                            className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-all duration-200 active:scale-[0.99] ${
                              isSelected ? 'border-primary bg-primary/10 shadow-sm' : 'border-border bg-card hover:border-primary/30'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <span
                                className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                                  isSelected ? 'border-primary bg-primary' : 'border-border'
                                }`}
                              >
                                {isSelected && <span className="size-2 rounded-full bg-primary-foreground" />}
                              </span>
                              <span className={`text-sm font-semibold ${isSelected ? 'text-primary' : 'text-foreground'}`}>
                                {durationLabel(m)}
                              </span>
                            </span>
                            <span className="text-sm font-bold tabular-nums text-foreground">
                              {formatMoney(priceFor(m), currency)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </section>

                  <section>
                    <SectionLabel icon={Clock}>Start times</SectionLabel>
                    <div className="mt-3">
                      {isClosed ? (
                        <EmptyNotice>This venue is closed on the selected date. Try another day.</EmptyNotice>
                      ) : slotsLoading ? (
                        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                          {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />
                          ))}
                        </div>
                      ) : slotsError ? (
                        <EmptyNotice>{slotsError}</EmptyNotice>
                      ) : !visibleSlots || visibleSlots.length === 0 ? (
                        <EmptyNotice>Nothing free for this duration on this day. Try a shorter duration or another date.</EmptyNotice>
                      ) : (
                        <>
                          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                            {visibleSlots.map((s) => {
                              const isSelected = selectedSlot?.startsAt === s.startsAt
                              const inRange =
                                !isSelected &&
                                s.available &&
                                selectedSlot &&
                                endsAtIso &&
                                s.startsAt >= selectedSlot.startsAt &&
                                s.startsAt < endsAtIso
                              const rangeEndLabel = new Date(new Date(s.startsAt).getTime() + slotMinutes * 60_000).toISOString()
                              return (
                                <button
                                  key={s.startsAt}
                                  type="button"
                                  disabled={!s.available}
                                  onClick={() => s.available && s.resourceId && setSelectedSlot({ startsAt: s.startsAt, resourceId: s.resourceId })}
                                  className={`flex w-full items-center justify-center rounded-xl border px-4 py-3 text-sm font-semibold tabular-nums transition-all duration-200 active:scale-[0.99] ${
                                    isSelected
                                      ? 'border-primary bg-primary text-primary-foreground shadow-md shadow-primary/20'
                                      : !s.available
                                        ? 'cursor-not-allowed border-border/40 bg-muted/40 text-muted-foreground/40 line-through'
                                        : inRange
                                          ? 'border-primary/50 bg-primary/10 text-primary'
                                          : 'border-border bg-card text-foreground hover:border-primary/40'
                                  }`}
                                >
                                  {time12(s.startsAt, timeZone)} – {time12(rangeEndLabel, timeZone)}
                                </button>
                              )
                            })}
                          </div>
                          {visibleSlots.every((s) => !s.available) && (
                            <p className="mt-3 text-sm text-muted-foreground">
                              Every slot on this date is taken for this duration — try another date.
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </section>
                </div>
              </>
            )}

            {hasSelection && (
              <div className="mt-6 rounded-xl border border-primary/20 bg-accent/40 p-4 text-sm">
                <dl className="space-y-1.5">
                  <SummaryRow k="Device" v={activeUnit?.name ?? selectedType?.name ?? '—'} />
                  <SummaryRow k="Setup" v={activeSetup?.name ?? 'Standard rate'} />
                  {isDayRateSetup ? (
                    <SummaryRow k="Dates" v={`${prettyDate(rangeStart, timeZone)} – ${prettyDate(rangeEnd, timeZone)}`} />
                  ) : (
                    <>
                      <SummaryRow k="Date" v={prettyDate(date, timeZone)} />
                      <SummaryRow k="Duration" v={durationLabel(duration)} />
                      <SummaryRow
                        k="Time"
                        v={endsAtIso ? `${time12(selectedSlot!.startsAt, timeZone)}–${time12(endsAtIso, timeZone)}` : '—'}
                      />
                    </>
                  )}
                  {takesPlayers && !activeSetup && <SummaryRow k="Players" v={String(headCount)} />}
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Price</dt>
                    <dd className="flex items-center gap-1.5 font-medium text-foreground">
                      {quoteLoading && <Loader2 size={13} className="animate-spin text-muted-foreground" />}
                      {quoteError ? (
                        <span className="text-destructive">{quoteError}</span>
                      ) : (
                        formatMoney(quote?.total ?? (isDayRateSetup ? 0 : priceFor(duration)), currency)
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            <WizardFooter onBack={() => setStep(0)} onNext={() => setStep(2)} nextLabel="Continue" nextDisabled={!hasSelection} />
          </div>
        )}

        {step === 2 && (
          <div className="mx-auto max-w-3xl rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <h2 className="text-lg font-semibold">Who&apos;s this for?</h2>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="future-customer-phone" className={wizardLabel}>
                  Phone <span className="text-destructive">*</span>
                </label>
                <div className="relative mt-1">
                  <input
                    id="future-customer-phone"
                    className={wizardInput}
                    value={customerPhone}
                    inputMode="tel"
                    required
                    autoFocus
                    onChange={(e) => setCustomerPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                    onBlur={() => setPhoneTouched(true)}
                  />
                  {checkingPhone && (
                    <Loader2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />
                  )}
                </div>
                {phoneError ? (
                  <p className={wizardError}>{phoneError}</p>
                ) : (
                  phoneChecked &&
                  existingCustomerName && (
                    <p className="mt-1 flex items-center gap-1 text-sm text-success">
                      <Check size={14} /> {existingCustomerName}
                    </p>
                  )
                )}
              </div>

              {needsName && (
                <div>
                  <label htmlFor="future-customer-name" className={wizardLabel}>
                    Customer name <span className="text-destructive">*</span>
                  </label>
                  <input
                    id="future-customer-name"
                    className={`${wizardInput} mt-1`}
                    value={customerName}
                    required
                    onChange={(e) => setCustomerName(e.target.value)}
                    onBlur={() => setNameTouched(true)}
                  />
                  {nameError && <p className={wizardError}>{nameError}</p>}
                </div>
              )}
            </div>

            {error && <p className={wizardError}>{error}</p>}
            <WizardFooter
              onBack={() => setStep(1)}
              onNext={continueFromCustomer}
              nextLabel="Continue"
              nextDisabled={checkingPhone}
            />
          </div>
        )}

        {step === 3 && (
          <div className="mx-auto max-w-3xl rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <h2 className="text-lg font-semibold">Confirm booking</h2>
            <p className="mt-1 text-sm text-muted-foreground">Check the details before booking.</p>

            {advancePaymentEnabled && (
              <div className="mt-5">
                <AdvanceTenderEditor
                  idPrefix="future-advance"
                  rows={advanceRows}
                  onChange={setAdvanceRows}
                  currency={currency}
                  hint="Money already taken from the customer before this booking — add one row per cash, card or UPI payment. Leave empty if nothing was collected upfront."
                />
              </div>
            )}

            {quoteWindow && (
              <div className="mt-5">
                <AddonPicker
                  branchId={branchId}
                  resourceId={quoteWindow.resourceId}
                  startsAt={quoteWindow.startsAt}
                  endsAt={quoteWindow.endsAt}
                  currency={currency}
                  value={addonSel}
                  onChange={setAddonSel}
                  onAvailable={setAddonAvail}
                />
              </div>
            )}

            <div className="mt-5 rounded-lg border border-border bg-muted/40 p-4 text-sm">
              <dl className="space-y-1.5">
                <SummaryRow k="Device" v={activeUnit?.name ?? selectedType?.name ?? '—'} />
                <SummaryRow k="Setup" v={activeSetup?.name ?? 'Base rate'} />
                {isDayRateSetup ? (
                  <SummaryRow k="Dates" v={`${prettyDate(rangeStart, timeZone)} – ${prettyDate(rangeEnd, timeZone)}`} />
                ) : (
                  <>
                    <SummaryRow k="Date" v={prettyDate(date, timeZone)} />
                    <SummaryRow
                      k="Time"
                      v={
                        selectedSlot && endsAtIso
                          ? `${time12(selectedSlot.startsAt, timeZone)}–${time12(endsAtIso, timeZone)}`
                          : '—'
                      }
                    />
                  </>
                )}
                <SummaryRow k="Customer" v={customerName.trim() || customerPhone} />
                <SummaryRow k="Phone" v={customerPhone} />
                {takesPlayers && !activeSetup && <SummaryRow k="Players" v={String(headCount)} />}
                {addonSel.length > 0 && <SummaryRow k="Add-ons" v={formatMoney(addonEstimate, currency)} />}
                {advanceTenders.length > 0 && (
                  <SummaryRow k="Collected now" v={formatMoney(sumAdvanceTenders(advanceTenders), currency)} />
                )}
                <div className="flex items-center justify-between border-t border-border pt-2 text-base font-bold text-foreground">
                  <span>Total</span>
                  <span className="flex items-center gap-1.5 tabular-nums">
                    {quoteLoading && <Loader2 size={14} className="animate-spin text-muted-foreground" />}
                    {quoteError ? (
                      <span className="text-sm font-medium text-destructive">{quoteError}</span>
                    ) : (
                      formatMoney((quote?.total ?? (isDayRateSetup ? 0 : priceFor(duration))) + addonEstimate, currency)
                    )}
                  </span>
                </div>
              </dl>
            </div>

            {error && <p className={wizardError}>{error}</p>}
            {canOverrideGrid && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                <label className="text-sm font-medium" htmlFor="grid-override-reason">
                  Manager override — why book outside the usual hours or slot grid?
                </label>
                <input
                  id="grid-override-reason"
                  value={gridReason}
                  onChange={(e) => setGridReason(e.target.value)}
                  maxLength={500}
                  placeholder="e.g. Private party, venue opening late for them"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-base"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Enter a reason, then press Confirm booking again. This is recorded in the audit log.
                </p>
              </div>
            )}
            <WizardFooter
              onBack={() => setStep(2)}
              onNext={submit}
              nextLabel="Confirm booking"
              pending={pending}
              nextDisabled={quoteLoading || !quote}
            />
          </div>
        )}
      </WizardCard>
    </div>
  )
}

function SummaryRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="font-medium text-foreground">{v}</dd>
    </div>
  )
}
