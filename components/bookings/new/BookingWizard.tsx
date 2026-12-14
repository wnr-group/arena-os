'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CalendarClock, History, Zap } from 'lucide-react'
import { BackdatedBookingForm, type BackdatedResource } from '@/components/bookings/BackdatedBookingForm'
import { WalkinWizard } from './WalkinWizard'
import { FutureWizard } from './FutureWizard'

export type WizardResource = {
  id: string
  name: string
  resourceTypeId: string
  typeName: string
  imageUrl: string | null
  /** The resource type's own hourly rate (rupees) — same figure the public
   *  booking site shows per duration; ignores any per-unit override since a
   *  type-level booking can't know which unit it'll land on yet. */
  hourlyRate: string
  capacity: number | null
  /** M21 per-head #4: 'per_resource' (default) or 'per_head' — gates the
   *  future-booking wizard's Players field. */
  pricingMode: string
  minPlayers: number
  /** M29 #4: board surcharge — a per_resource type with extraPlayerRate set
   *  bills base + extra players × rate (weekday figure here; the day-resolved
   *  rate arrives via the availability fetch). Null = no surcharge. */
  includedPlayers: number
  extraPlayerRate: string | null
  /** M24 #4: this unit's own active named setups, if any — empty for every
   *  resource that hasn't had one defined (see components/settings/
   *  ResourceSetupsModal.tsx), which keeps every existing tenant's wizard
   *  behaviour unchanged. */
  setups: { id: string; name: string; rate: string; rateUnit: 'hour' | 'day' }[]
}

/**
 * Full-page "New booking" shell (M21 #3) — the premium replacement for the
 * old in-place modal. Two tabs, each a multi-step wizard; picking a tab is
 * purely presentational, same as before: startWalkin/createBooking each
 * re-validate everything server-side regardless of which tab got you there.
 */
export function BookingWizard({
  branchId,
  timeZone,
  currency,
  today,
  initialDate,
  maxAdvanceDays,
  slotMinutes,
  closedWeekdays = [],
  canChangeSettings = false,
  initialTab,
  initialResourceTypeId,
  initialResourceId,
  resources,
  walkinEnabled,
  advancePaymentEnabled,
  pastEnabled = false,
  pastResources = [],
}: {
  branchId: string
  timeZone: string
  currency: string
  today: string
  initialDate: string
  /** M37 #4: the venue's advance-booking window - applies to the Future tab only (walk-ins start now). */
  maxAdvanceDays: number
  /** The venue's booking time step in minutes (0162). */
  slotMinutes?: number
  closedWeekdays?: number[]
  canChangeSettings?: boolean
  initialTab: 'walkin' | 'future' | 'past'
  initialResourceTypeId?: string
  initialResourceId?: string
  resources: WizardResource[]
  walkinEnabled: boolean
  /** M26 #4: "amount collected now" — gaming_cafe only. */
  advancePaymentEnabled: boolean
  /** Owner/manager only: offer "Past booking" (recordBackdatedBooking re-checks the role server-side). */
  pastEnabled?: boolean
  pastResources?: BackdatedResource[]
}) {
  const [tab, setTab] = useState<'walkin' | 'future' | 'past'>(initialTab)
  const showModeCards = walkinEnabled || pastEnabled

  return (
    <div className="px-4 py-8 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/dashboard/bookings" className="inline-flex items-center gap-1.5 transition hover:text-foreground">
          <ArrowLeft size={14} /> Bookings
        </Link>
        <span aria-hidden className="text-border-strong">/</span>
        <span className="font-medium text-foreground">New</span>
      </nav>

      <header className="mt-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">New booking</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Start a session now, reserve a slot for later, or record one that already happened.
        </p>
      </header>

      {showModeCards && (
        <div
          role="tablist"
          aria-label="Booking type"
          className={`mt-6 grid grid-cols-1 gap-3 ${walkinEnabled && pastEnabled ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
        >
          {walkinEnabled && (
            <ModeCard
              selected={tab === 'walkin'}
              onClick={() => setTab('walkin')}
              icon={<Zap size={20} />}
              title="Walk-in"
              description="A customer is here right now — start their session in a couple of taps."
            />
          )}
          <ModeCard
            selected={tab === 'future'}
            onClick={() => setTab('future')}
            icon={<CalendarClock size={20} />}
            title="Future booking"
            description="Reserve a date, duration and time slot for later."
          />
          {pastEnabled && (
            <ModeCard
              selected={tab === 'past'}
              onClick={() => setTab('past')}
              icon={<History size={20} />}
              title="Past booking"
              description="Record a session that already happened but was never logged."
            />
          )}
        </div>
      )}

      <div className="mt-6">
        {tab === 'past' && pastEnabled ? (
          <BackdatedBookingForm
            embedded
            branchId={branchId}
            timeZone={timeZone}
            currency={currency}
            today={today}
            resources={pastResources}
          />
        ) : tab === 'walkin' && walkinEnabled ? (
          <WalkinWizard
            branchId={branchId}
            timeZone={timeZone}
            currency={currency}
            advancePaymentEnabled={advancePaymentEnabled}
          />
        ) : (
          <FutureWizard
            branchId={branchId}
            timeZone={timeZone}
            currency={currency}
            today={today}
            initialDate={initialDate}
            maxAdvanceDays={maxAdvanceDays}
            slotMinutes={slotMinutes}
            closedWeekdays={closedWeekdays}
            canChangeSettings={canChangeSettings}
            initialResourceTypeId={initialResourceTypeId}
            initialResourceId={initialResourceId}
            resources={resources}
            advancePaymentEnabled={advancePaymentEnabled}
          />
        )}
      </div>
    </div>
  )
}

/** A premium, self-describing tile for the Walk-in/Future-booking choice —
 *  the same selected-tile treatment components/bookings/new/wizard-ui.tsx's
 *  SelectableTile uses elsewhere in this wizard, sized up with room for a
 *  one-line description since this is the very first decision in the flow. */
function ModeCard({
  selected,
  onClick,
  icon,
  title,
  description,
}: {
  selected: boolean
  onClick: () => void
  icon: React.ReactNode
  title: string
  description: string
}) {
  return (
    <button
      type="button"
      role="tab"
      onClick={onClick}
      aria-selected={selected}
      className={`group flex items-start gap-3 rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        selected
          ? 'border-primary bg-accent/40 ring-1 ring-primary'
          : 'border-border bg-card hover:border-border-strong hover:bg-muted/60'
      }`}
    >
      <span
        className={`flex size-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
          selected
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-border bg-muted text-muted-foreground group-hover:text-foreground'
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-5 text-foreground">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{description}</span>
      </span>
    </button>
  )
}
