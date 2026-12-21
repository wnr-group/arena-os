'use client'

import { useEffect, useState, useTransition } from 'react'
import { EmptyState } from '@/components/ui/EmptyState'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { SettingsDrawer } from '@/components/ui/SettingsDrawer'
import { Armchair, ArrowLeftRight, Ban, CalendarClock, UserRound, Clock3, Combine, Loader2, Plus, Receipt, ReceiptText, Split, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { SeatTableDialog } from './SeatTableDialog'
import { TransferTableDialog } from './TransferTableDialog'
import { MergeTablesDialog } from './MergeTablesDialog'
import { SplitTableDialog } from './SplitTableDialog'
import { TakeOrderDialog, type CategoryOption, type MenuItemOption } from '@/components/orders/TakeOrderDialog'
import { VoidCompDialog } from '@/components/orders/VoidCompDialog'
import { CancelBookingDialog } from '@/components/bookings/CancelBookingDialog'
import { setBookingStatus, requestBill } from '@/lib/actions/bookings'
import { setSessionServer } from '@/lib/actions/sections'
import { groupTablesBySection } from '@/lib/sections/rules'
import { formatMoney, timeInZone } from '@/lib/format'
import type { HappyHourRule } from '@/lib/happy-hours/apply'
import type { OrderSummary } from '@/components/bookings/BookingsView'
import { WaitlistPanel, type WaitlistItem } from '@/components/waitlist/WaitlistPanel'
import type { TableStatus } from '@/lib/booking/table-status'

/** Poll for status changes from other terminals (another waiter, the kitchen,
 *  a QR bill request) — real-time push is a later milestone (AROS-96), same
 *  simplest-workable approach components/kitchen/KitchenQueue.tsx already
 *  uses for the same reason. */
const POLL_MS = 5000
/** How often the "seated Xm" label re-renders between polls. */
const CLOCK_MS = 15000

/** A confirmed, not-yet-seated reservation for today (M20). */
export type FloorReservation = {
  bookingId: string
  tableId: string
  guestName: string | null
  partySize: number | null
  /** ISO */
  reservedFor: string
}

export type TableRow = {
  id: string
  name: string
  typeName: string
  color: string | null
  bookingId: string | null
  bookingNumber: string | null
  coverCount: number | null
  customerName: string | null
  customerPhone: string | null
  checkedInAt: string | null
  billRequestedAt: string | null
  status: TableStatus
  runningTotal: number
  /** M20 (0152): floor section (null = unsectioned). */
  sectionId: string | null
  sectionName: string | null
  sectionSort: number | null
  /** The server on the running session (null if none / table is free). */
  sessionServerId: string | null
  /** Session's server, or for a free table whoever is assigned to it. */
  serverName: string | null
}

const STATUS_LABEL: Record<TableStatus, string> = {
  free: 'Free',
  seated: 'Seated',
  ordered: 'Ordered',
  served: 'Served',
  bill_requested: 'Bill requested',
  needs_cleaning: 'Needs cleaning',
}

const STATUS_BADGE: Record<TableStatus, string> = {
  free: 'bg-muted text-muted-foreground',
  seated: 'bg-blue-500/10 text-blue-600',
  ordered: 'bg-amber-500/10 text-amber-600',
  served: 'bg-emerald-500/10 text-emerald-600',
  bill_requested: 'bg-accent text-primary',
  needs_cleaning: 'bg-rose-500/10 text-rose-600',
}

/** Floor-plan colour groups: a free table with an upcoming reservation reads
 *  as "reserved"; every running status is "occupied" (the exact status still
 *  shows as the tile's small label). */
type TileTone = 'available' | 'occupied' | 'reserved' | 'cleaning'

const TONE_TILE: Record<TileTone, string> = {
  available: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:border-emerald-500/60 dark:text-emerald-400',
  occupied: 'border-violet-500/30 bg-violet-500/10 text-violet-700 hover:border-violet-500/60 dark:text-violet-400',
  reserved: 'border-amber-500/30 bg-amber-500/10 text-amber-700 hover:border-amber-500/60 dark:text-amber-400',
  cleaning: 'border-border bg-muted text-muted-foreground hover:border-foreground/30',
}

const TONE_DOT: Record<TileTone, string> = {
  available: 'bg-emerald-500',
  occupied: 'bg-violet-500',
  reserved: 'bg-amber-500',
  cleaning: 'bg-muted-foreground',
}

const TONE_LABEL: Record<TileTone, string> = {
  available: 'Available',
  occupied: 'Occupied',
  reserved: 'Reserved',
  cleaning: 'Cleaning',
}

function tileTone(status: TableStatus, isOccupied: boolean, hasReservation: boolean): TileTone {
  if (status === 'needs_cleaning') return 'cleaning'
  if (isOccupied) return 'occupied'
  return hasReservation ? 'reserved' : 'available'
}

function elapsedLabel(since: string, now: number): string {
  const mins = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

/** Restaurant floor plan: table statuses, occupancy, and quick actions per table. */
export function FloorView({
  branchId,
  reservationsOn,
  upcomingReservations,
  waitlistOn,
  waitlist,
  servers,
  currency,
  timeZone,
  tables,
  categories,
  menuItems,
  happyHours,
  popularItemIds,
  ordersByBooking,
  canRequestVoidComp,
  canToggle86,
  settingsPanel,
}: {
  branchId: string
  /** Reservations are enabled for this venue + plan (M20). */
  reservationsOn: boolean
  upcomingReservations: FloorReservation[]
  /** The walk-in waitlist is enabled for this venue + plan (M20). */
  waitlistOn: boolean
  /** Active (waiting/notified) parties, in arrival order. */
  waitlist: WaitlistItem[]
  /** Servers a front-of-house user may reassign a running table to (M20); empty hides the control. */
  servers: { id: string; name: string }[]
  currency: string
  timeZone: string
  tables: TableRow[]
  categories: CategoryOption[]
  menuItems: MenuItemOption[]
  happyHours: HappyHourRule[]
  popularItemIds?: string[]
  ordersByBooking: Record<string, OrderSummary[]>
  /** Gates the void/comp button — a UI nicety only; requestVoidOrderItem
   *  re-checks the role server-side regardless (M17 #6). A manager/owner's
   *  request is applied immediately; anyone else's goes to the approval
   *  queue at /orders/void-requests. */
  canRequestVoidComp: boolean
  /** Gates the inline 86/un-86 toggle in TakeOrderDialog — a UI nicety only;
   *  setMenuItemAvailability re-checks canManageKitchen() server-side
   *  regardless (M17 #7). */
  canToggle86: boolean
  /** Floor sections & servers form, for managers (rendered in a drawer); omitted for everyone else. */
  settingsPanel?: React.ReactNode
}) {
  const router = useRouter()
  const [now, setNow] = useState(() => Date.now())
  const [seatTarget, setSeatTarget] = useState<TableRow | null>(null)
  const [selected, setSelected] = useState<TableRow | null>(null)
  const [cancelTarget, setCancelTarget] = useState<TableRow | null>(null)
  const [orderDialog, setOrderDialog] = useState<{ bookingId: string; bookingLabel: string; coverCount: number | null } | null>(
    null,
  )
  const [transferTarget, setTransferTarget] = useState<TableRow | null>(null)
  const [mergeTarget, setMergeTarget] = useState<TableRow | null>(null)
  const [splitTarget, setSplitTarget] = useState<TableRow | null>(null)
  const [voidTarget, setVoidTarget] = useState<{ itemId: string; itemName: string; qty: number } | null>(null)
  const [pending, start] = useTransition()
  const [actingAction, setActingAction] = useState<string | null>(null)

  useEffect(() => {
    const id = setInterval(() => router.refresh(), POLL_MS)
    return () => clearInterval(id)
  }, [router])

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => clearInterval(id)
  }, [])

  // The detail panel is keyed off `tables`, so a poll that changes the
  // selected table's status (another terminal took an order, the kitchen
  // marked it served) is reflected without the waiter having to reopen it.
  const liveSelected = selected ? (tables.find((t) => t.id === selected.id) ?? null) : null
  const freeTables = tables.filter((t) => !t.bookingId)
  // Earliest still-to-come reservation per table (M20), for the tile badge.
  const nextReservationByTable = new Map<string, FloorReservation>()
  for (const r of [...upcomingReservations].sort((a, b) => a.reservedFor.localeCompare(b.reservedFor))) {
    if (!nextReservationByTable.has(r.tableId)) nextReservationByTable.set(r.tableId, r)
  }
  const reservedTime = (iso: string) => timeInZone(iso, timeZone)

  function act(action: string, fn: () => Promise<{ error?: string }>) {
    setActingAction(action)
    start(async () => {
      const r = await fn()
      if (r.error) toast.error(r.error)
      else {
        setSelected(null)
        router.refresh()
      }
      setActingAction(null)
    })
  }

  const toneCounts = tables.reduce<Record<TileTone, number>>(
    (acc, t) => {
      acc[tileTone(t.status, Boolean(t.bookingId), nextReservationByTable.has(t.id))]++
      return acc
    },
    { available: 0, occupied: 0, reserved: 0, cleaning: 0 },
  )

  return (
    <div className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Floor</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Your dining room at a glance. Select a free table to seat a party, or an occupied one to take orders and bill.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {settingsPanel && (
          <SettingsDrawer title="Floor settings" description="Organise the floor into sections and say who is serving where." label="Floor settings">
            {settingsPanel}
          </SettingsDrawer>
        )}
        {reservationsOn && (
          <Link
            href="/dashboard/reservations"
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            <CalendarClock size={15} /> Reservations
            {upcomingReservations.length > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
                {upcomingReservations.length}
              </span>
            )}
          </Link>
        )}
        </div>
      </div>

      {tables.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Armchair}
            title="No tables set up yet"
            description="Add a resource type with no hourly rate (for example “Table”), then add your tables to it."
            action={
              <Link href="/dashboard/settings/resources/types" className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
                Set up tables
              </Link>
            }
          />
        </div>
      ) : (
        <div className={waitlistOn ? 'mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]' : 'mt-6'}>
          <div>
          <div className="space-y-7 rounded-2xl border bg-card p-5 shadow-sm sm:p-8">
            {groupTablesBySection(tables).map((group) => (
              <div key={group.sectionId ?? 'none'}>
                {group.name && (
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                    {group.name}
                    <span className="text-xs font-normal normal-case text-muted-foreground/70">{group.tables.length} tables</span>
                  </h2>
                )}
                <div className={`grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 ${waitlistOn ? 'xl:grid-cols-4 2xl:grid-cols-5' : ''}`}>
                  {group.tables.map((t) => {
                    const isOccupied = Boolean(t.bookingId)
                    const nextRes = nextReservationByTable.get(t.id)
                    const tone = tileTone(t.status, isOccupied, Boolean(nextRes))
                    return (
                      <button
                        key={t.id}
                        onClick={() => (isOccupied ? setSelected(t) : setSeatTarget(t))}
                        title={isOccupied ? undefined : 'Tap to seat'}
                        className={`group flex min-h-28 flex-col items-center justify-center gap-1 rounded-2xl border p-3 text-center transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${TONE_TILE[tone]}`}
                      >
                        <Armchair size={16} className="shrink-0 opacity-70" />
                        <span className="max-w-full truncate text-sm font-semibold tracking-tight">{t.name}</span>
                        {isOccupied && (
                          <span className="text-[10px] font-medium uppercase tracking-wide opacity-70">{STATUS_LABEL[t.status]}</span>
                        )}
                        <span className="flex items-center gap-1 text-xs opacity-80">
                          <Users size={12} className="shrink-0" />
                          <span className="max-w-full truncate">
                            {isOccupied ? (t.coverCount ?? '—') : t.typeName}
                            {isOccupied && t.customerName ? ` · ${t.customerName}` : ''}
                          </span>
                        </span>
                        {isOccupied && t.checkedInAt && (
                          <span className="flex items-center gap-1 text-xs opacity-80">
                            <Clock3 size={12} className="shrink-0" />
                            {elapsedLabel(t.checkedInAt, now)}
                          </span>
                        )}
                        {isOccupied && t.runningTotal > 0 && (
                          <span className="text-xs font-semibold tabular-nums">{formatMoney(t.runningTotal, currency)}</span>
                        )}
                        {nextRes && (
                          <span className="flex max-w-full items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <CalendarClock size={11} className="shrink-0" />
                            <span className="truncate">
                              {reservedTime(nextRes.reservedFor)}
                              {nextRes.guestName ? ` · ${nextRes.guestName}` : ''}
                              {nextRes.partySize ? ` · ${nextRes.partySize}` : ''}
                            </span>
                          </span>
                        )}
                        {t.serverName && (
                          <span className="flex max-w-full items-center gap-1 text-[11px] opacity-70">
                            <UserRound size={11} className="shrink-0" />
                            <span className="truncate">{t.serverName}</span>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-xs text-muted-foreground">
            {(Object.keys(TONE_LABEL) as TileTone[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${TONE_DOT[k]}`} />
                {TONE_LABEL[k]}
                <span className="font-semibold tabular-nums text-foreground">{toneCounts[k]}</span>
              </span>
            ))}
          </div>
          </div>
          {waitlistOn && (
            <WaitlistPanel
              branchId={branchId}
              entries={waitlist}
              tables={tables.map((t) => ({ id: t.id, name: t.name, occupied: Boolean(t.bookingId) }))}
            />
          )}
        </div>
      )}

      {seatTarget && (
        <SeatTableDialog
          branchId={branchId}
          tableId={seatTarget.id}
          tableName={seatTarget.name}
          onClose={() => setSeatTarget(null)}
          onSeated={(bookingId, coverCount) => {
            setSeatTarget(null)
            router.refresh()
            toast.success(`${seatTarget.name} seated.`)
            setOrderDialog({ bookingId, bookingLabel: seatTarget.name, coverCount })
          }}
        />
      )}

      {liveSelected && liveSelected.bookingId && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">{liveSelected.name}</h2>
              <button
                onClick={() => setSelected(null)}
                aria-label="Close"
                className="text-muted-foreground hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>

            <span
              className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[liveSelected.status]}`}
            >
              {STATUS_LABEL[liveSelected.status]}
            </span>

            <dl className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Booking</dt>
                <dd className="text-right font-medium">{liveSelected.bookingNumber}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Guests</dt>
                <dd className="text-right font-medium">{liveSelected.coverCount ?? '—'}</dd>
              </div>
              {servers.length > 0 && (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Server</dt>
                  <dd>
                    <select
                      className="rounded-md border bg-background px-2 py-1 text-sm"
                      value={liveSelected.sessionServerId ?? ''}
                      disabled={pending}
                      onChange={(e) => act('set_server', () => setSessionServer(liveSelected.bookingId!, e.target.value || null))}
                    >
                      <option value="">Unassigned</option>
                      {servers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </dd>
                </div>
              )}
              {liveSelected.customerName && (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Customer</dt>
                  <dd className="text-right font-medium">{liveSelected.customerName}</dd>
                </div>
              )}
              {liveSelected.checkedInAt && (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Seated</dt>
                  <dd className="text-right font-medium">{elapsedLabel(liveSelected.checkedInAt, now)} ago</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Running total</dt>
                <dd className="text-right font-medium">{formatMoney(liveSelected.runningTotal, currency)}</dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() =>
                  setOrderDialog({
                    bookingId: liveSelected.bookingId!,
                    bookingLabel: liveSelected.name,
                    coverCount: liveSelected.coverCount,
                  })
                }
                disabled={menuItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                <Plus size={15} /> Take order
              </button>
              <Link
                href={`/dashboard/tab/${liveSelected.bookingId}`}
                className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
              >
                <Receipt size={15} /> View tab
              </Link>
              <Link
                href={`/dashboard/pos/${liveSelected.bookingId}`}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:opacity-90"
              >
                <ReceiptText size={15} /> Bill
              </Link>
              {!liveSelected.billRequestedAt && liveSelected.status !== 'needs_cleaning' && (
                <button
                  onClick={() => act('request_bill', () => requestBill(liveSelected.bookingId!))}
                  disabled={pending}
                  className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
                >
                  {actingAction === 'request_bill' && <Loader2 size={14} className="animate-spin" />}
                  Request bill
                </button>
              )}
              <button
                onClick={() => act('complete', () => setBookingStatus(liveSelected.bookingId!, 'completed'))}
                disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
              >
                {actingAction === 'complete' && <Loader2 size={14} className="animate-spin" />}
                {liveSelected.status === 'needs_cleaning' ? 'Table cleaned' : 'Mark table free'}
              </button>
              {liveSelected.status !== 'needs_cleaning' && (
                <>
                  <button
                    onClick={() => setTransferTarget(liveSelected)}
                    disabled={pending || freeTables.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
                  >
                    <ArrowLeftRight size={15} /> Transfer
                  </button>
                  <button
                    onClick={() => setMergeTarget(liveSelected)}
                    disabled={pending || tables.filter((t) => t.bookingId && t.id !== liveSelected.id).length === 0}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
                  >
                    <Combine size={15} /> Merge
                  </button>
                  <button
                    onClick={() => setSplitTarget(liveSelected)}
                    disabled={pending || freeTables.length === 0 || (liveSelected.coverCount ?? 0) < 2}
                    title={(liveSelected.coverCount ?? 0) < 2 ? 'Needs at least 2 guests to split' : undefined}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
                  >
                    <Split size={15} /> Split
                  </button>
                </>
              )}
              <button
                onClick={() => liveSelected.bookingId && setCancelTarget(liveSelected)}
                disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 px-3 py-1.5 text-sm font-medium text-destructive transition hover:bg-destructive/10 disabled:opacity-50"
              >
                Cancel session
              </button>
            </div>

            <div className="mt-4 border-t pt-3">
              <h3 className="text-sm font-semibold text-muted-foreground">Food orders</h3>
              {(ordersByBooking[liveSelected.bookingId] ?? []).length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No food orders yet.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {(ordersByBooking[liveSelected.bookingId] ?? []).map((o) => (
                    <div key={o.orderId} className="rounded-md border p-2.5 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{o.orderNumber}</span>
                        <span className="text-xs capitalize text-muted-foreground">{o.status}</span>
                      </div>
                      <ul className="mt-1 space-y-0.5">
                        {o.items.map((it) => (
                          <li
                            key={it.itemId}
                            className={`flex justify-between gap-2 text-muted-foreground ${it.voidStatus !== 'active' ? 'opacity-50' : ''}`}
                          >
                            <span className="truncate">
                              <span className={it.voidStatus !== 'active' ? 'line-through' : undefined}>
                                {it.qty}× {it.itemName}
                              </span>
                              {it.modifiers.length > 0 && (
                                <span className="ml-1 text-xs text-primary">— {it.modifiers.join(', ')}</span>
                              )}
                              {it.voidStatus !== 'active' && (
                                <span
                                  className={`ml-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                    it.voidStatus === 'comped'
                                      ? 'bg-accent text-primary'
                                      : 'bg-destructive/10 text-destructive'
                                  }`}
                                  title={it.voidReason ?? undefined}
                                >
                                  {it.voidStatus === 'comped' ? 'Comped' : 'Voided'}
                                </span>
                              )}
                              {it.voidStatus === 'active' && it.pendingVoidMode && (
                                <span
                                  className="ml-1.5 inline-flex items-center rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600"
                                  title="Awaiting manager approval"
                                >
                                  {it.pendingVoidMode === 'comp' ? 'Comp requested' : 'Void requested'}
                                </span>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 text-right">
                              <span className={it.voidStatus !== 'active' ? 'line-through' : undefined}>
                                {formatMoney(Number(it.unitPrice) * it.qty, currency)}
                              </span>
                              {canRequestVoidComp && it.voidStatus === 'active' && !it.pendingVoidMode && o.status === 'open' && (
                                <button
                                  type="button"
                                  onClick={() => setVoidTarget({ itemId: it.itemId, itemName: it.itemName, qty: it.qty })}
                                  title="Void or comp this item"
                                  className="rounded p-0.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Ban size={13} />
                                </button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {transferTarget && transferTarget.bookingId && (
        <TransferTableDialog
          bookingId={transferTarget.bookingId}
          sourceTableName={transferTarget.name}
          freeTables={freeTables}
          onClose={() => setTransferTarget(null)}
          onTransferred={(targetName) => {
            setTransferTarget(null)
            setSelected(null)
            router.refresh()
            toast.success(`${transferTarget.name} moved to ${targetName}.`)
          }}
        />
      )}

      {mergeTarget && mergeTarget.bookingId && (
        <MergeTablesDialog
          bookingId={mergeTarget.bookingId}
          sourceTableName={mergeTarget.name}
          otherOccupiedTables={tables
            .filter((t) => t.bookingId && t.id !== mergeTarget.id)
            .map((t) => ({ bookingId: t.bookingId!, name: t.name, coverCount: t.coverCount }))}
          onClose={() => setMergeTarget(null)}
          onMerged={(intoTableName) => {
            setMergeTarget(null)
            setSelected(null)
            router.refresh()
            toast.success(`${mergeTarget.name} merged into ${intoTableName}.`)
          }}
        />
      )}

      {splitTarget && splitTarget.bookingId && (
        <SplitTableDialog
          bookingId={splitTarget.bookingId}
          sourceTableName={splitTarget.name}
          sourceCoverCount={splitTarget.coverCount}
          openOrders={(ordersByBooking[splitTarget.bookingId] ?? []).filter((o) => o.status === 'open')}
          freeTables={freeTables}
          currency={currency}
          onClose={() => setSplitTarget(null)}
          onSplit={(_newBookingId, newBookingNumber, targetName) => {
            setSplitTarget(null)
            setSelected(null)
            router.refresh()
            toast.success(`Split off to ${targetName} as ${newBookingNumber}.`)
          }}
        />
      )}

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
          seatCount={orderDialog.coverCount}
          timeZone={timeZone}
          onClose={() => setOrderDialog(null)}
          onCreated={() => {
            setOrderDialog(null)
            router.refresh()
            toast.success('Order sent to the kitchen.')
          }}
        />
      )}

      {voidTarget && (
        <VoidCompDialog
          item={voidTarget}
          onClose={() => setVoidTarget(null)}
          onDone={(mode, status) => {
            setVoidTarget(null)
            router.refresh()
            if (status === 'pending') {
              toast.success('Sent for manager approval.')
            } else {
              toast.success(mode === 'comp' ? 'Item comped.' : 'Item voided.')
            }
          }}
        />
      )}

      {cancelTarget && cancelTarget.bookingId && (
        <CancelBookingDialog
          bookingId={cancelTarget.bookingId}
          title={`Cancel table session ${cancelTarget.bookingNumber}?`}
          description={`This will free up ${cancelTarget.name} without billing it. This cannot be undone.`}
          confirmText="Cancel session"
          onClose={() => setCancelTarget(null)}
          onDone={() => {
            const name = cancelTarget.name
            setCancelTarget(null)
            setSelected(null)
            router.refresh()
            toast.success(`${name} freed up.`)
          }}
        />
      )}
    </div>
  )
}
