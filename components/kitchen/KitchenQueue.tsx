'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Clock, Flame, CheckCircle2, Bell, Loader2, Printer, Smartphone, MapPin, PackageX, type LucideIcon } from 'lucide-react'
import { updateKotStatus } from '@/lib/actions/kots'
import type { KotStatus } from '@/lib/kots/service'
import { STATUS_LABEL } from '@/lib/kots/labels'
import { EightySixPanel, type EightySixItem } from './EightySixPanel'
import { OrderTypeBadge } from '@/components/orders/OrderTypeBadge'

export type { KotStatus }
export type KotTicketItem = {
  itemId: string
  itemName: string
  qty: number
  specialInstructions: string | null
  /** Chosen modifier option names (M17 #8) — e.g. ["Large", "Extra cheese"]. */
  modifiers: string[]
}
export type KotTicket = {
  kotId: string
  kotNumber: string
  status: KotStatus
  createdAt: string
  orderNumber: string
  channel: 'staff' | 'online'
  stationName: string | null
  orderType: 'dine_in' | 'takeaway' | 'delivery' | 'counter'
  contactName: string | null
  pickupAt: string | null
  items: KotTicketItem[]
}

/** Poll for new/updated tickets. Simplest workable approach for a handful of
 * live tickets on a kitchen tablet — real-time websockets are a later
 * milestone (AROS-96). */
const POLL_MS = 5000
/** How often the "waiting Xm" label re-renders between polls. */
const CLOCK_MS = 15000

const STATUS_BADGE: Record<KotStatus, string> = {
  pending: 'bg-amber-500/10 text-amber-600',
  preparing: 'bg-blue-500/10 text-blue-600',
  ready: 'bg-emerald-500/10 text-emerald-600',
  served: 'bg-muted text-muted-foreground',
  cancelled: 'bg-destructive/10 text-destructive',
}

/** The one legal forward move the dashboard offers for each status. */
const NEXT_ACTION: Partial<Record<KotStatus, { status: KotStatus; label: string; icon: LucideIcon }>> = {
  pending: { status: 'preparing', label: 'Start preparing', icon: Flame },
  preparing: { status: 'ready', label: 'Mark ready', icon: CheckCircle2 },
  ready: { status: 'served', label: 'Mark served', icon: Bell },
}

/** The board's columns, left to right — one per live ticket status. */
const COLUMNS: { status: KotStatus; title: string; hint: string; head: string; dot: string }[] = [
  { status: 'pending', title: 'New', hint: 'Just arrived', head: 'text-amber-700 dark:text-amber-400', dot: 'bg-amber-500' },
  { status: 'preparing', title: 'Preparing', hint: 'Being cooked', head: 'text-blue-700 dark:text-blue-400', dot: 'bg-blue-500' },
  { status: 'ready', title: 'Ready', hint: 'Waiting to be served', head: 'text-emerald-700 dark:text-emerald-400', dot: 'bg-emerald-500' },
]

function elapsedLabel(createdAt: string, now: number): string {
  const mins = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

export function KitchenQueue({ tickets, menuItems }: { tickets: KotTicket[]; menuItems: EightySixItem[] }) {
  const router = useRouter()
  const [now, setNow] = useState(() => Date.now())
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [show86Panel, setShow86Panel] = useState(false)
  const [, startTransition] = useTransition()

  useEffect(() => {
    const id = setInterval(() => router.refresh(), POLL_MS)
    return () => clearInterval(id)
  }, [router])

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => clearInterval(id)
  }, [])

  function advance(kotId: string, status: KotStatus) {
    setError(null)
    setPendingId(kotId)
    startTransition(async () => {
      const r = await updateKotStatus(kotId, status)
      if (r.error) setError(r.error)
      else router.refresh()
      setPendingId(null)
    })
  }

  return (
    <div className="mt-6 space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShow86Panel(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium transition hover:bg-muted"
        >
          <PackageX size={15} /> 86 items
        </button>
      </div>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {tickets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-12 text-center text-base text-muted-foreground">
          No active tickets. New orders will appear here automatically.
        </div>
      ) : (
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const inColumn = tickets.filter((t) => t.status === col.status)
          return (
            <section
              key={col.status}
              aria-label={`${col.title} tickets`}
              className="min-h-40 rounded-2xl border border-border bg-muted/30 p-3"
            >
              <header className="mb-3 flex items-center justify-between gap-2 px-1">
                <h2 className={`flex items-center gap-2 text-sm font-semibold ${col.head}`}>
                  <span aria-hidden className={`size-2 rounded-full ${col.dot}`} />
                  {col.title}
                  <span className="text-xs font-normal text-muted-foreground">· {col.hint}</span>
                </h2>
                <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-background px-2 py-0.5 text-xs font-semibold tabular-nums shadow-sm ring-1 ring-border">
                  {inColumn.length}
                </span>
              </header>
              <div className="space-y-3">
                {inColumn.length === 0 && (
                  <p className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
                    No tickets
                  </p>
                )}
                {inColumn.map((ticket) => {
          const next = NEXT_ACTION[ticket.status]
          const Icon = next?.icon
          const isPending = pendingId === ticket.kotId
          return (
            <div key={ticket.kotId} className="rounded-xl border border-border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-base font-semibold">{ticket.kotNumber}</span>
                  <OrderTypeBadge orderType={ticket.orderType} contactName={ticket.contactName} pickupAt={ticket.pickupAt} />
                  {ticket.channel === 'online' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                      <Smartphone size={10} /> Online
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/dashboard/kitchen/${ticket.kotId}/print`}
                    aria-label={`Print ticket ${ticket.kotNumber}`}
                    className="text-muted-foreground transition hover:text-foreground"
                  >
                    <Printer size={16} />
                  </Link>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_BADGE[ticket.status]}`}
                  >
                    {STATUS_LABEL[ticket.status]}
                  </span>
                </div>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-muted-foreground">
                <Clock size={12} /> waiting {elapsedLabel(ticket.createdAt, now)} · order {ticket.orderNumber}
                {ticket.stationName && (
                  <>
                    {' '}
                    · <MapPin size={12} /> {ticket.stationName}
                  </>
                )}
              </p>

              <ul className="mt-3 space-y-1 text-sm">
                {ticket.items.map((item) => (
                  <li key={item.itemId}>
                    <span className="font-medium">
                      {item.qty}× {item.itemName}
                    </span>
                    {item.modifiers.length > 0 && (
                      <span className="block text-xs font-medium text-primary">— {item.modifiers.join(', ')}</span>
                    )}
                    {item.specialInstructions && (
                      <span className="block text-xs text-muted-foreground">— {item.specialInstructions}</span>
                    )}
                  </li>
                ))}
              </ul>

              {next && Icon && (
                <button
                  type="button"
                  onClick={() => advance(ticket.kotId, next.status)}
                  disabled={isPending}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3.5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isPending ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
                  {next.label}
                </button>
              )}
            </div>
          )
                })}
              </div>
            </section>
          )
        })}
      </div>
      )}

      {show86Panel && <EightySixPanel items={menuItems} onClose={() => setShow86Panel(false)} />}
    </div>
  )
}
