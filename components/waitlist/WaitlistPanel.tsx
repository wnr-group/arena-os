'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { BellRing, Clock3, ListOrdered, Loader2, Phone, Plus, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  addToWaitlist,
  getWaitQuote,
  notifyWaitlistParty,
  removeFromWaitlist,
  seatFromWaitlist,
} from '@/lib/actions/waitlist'
import { isValidPhone } from '@/lib/customers/phone'
import { isOverQuote, waitedMinutes, waitlistSummary } from '@/lib/waitlist/rules'

/** Re-render cadence for the waited-minutes labels; FloorView already polls the data. */
const CLOCK_MS = 15000
const input = 'w-full rounded-md border bg-background px-3 py-2 text-base outline-none focus:ring-2 focus:ring-ring'
const label = 'text-sm font-medium text-muted-foreground'

export type WaitlistItem = {
  id: string
  name: string
  phone: string | null
  partySize: number
  quotedWaitMinutes: number | null
  notes: string | null
  status: string
  /** ISO */
  createdAt: string
  notifiedAt: string | null
}

export type WaitlistTable = { id: string; name: string; occupied: boolean }

function AddDialog({ branchId, onClose, onAdded }: { branchId: string; onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [party, setParty] = useState('2')
  const [quote, setQuote] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    getWaitQuote(branchId).then((r) => {
      if (!r.estimate) return
      setQuote(String(r.estimate.minutes))
      setHint(
        r.estimate.minutes === 0
          ? 'A table is free right now.'
          : `Suggested from ~${r.estimate.avgTurnMinutes} min average turnover and ${r.estimate.queueAhead} ahead in line.`,
      )
    })
  }, [branchId])

  const n = Number(party)
  const phoneError = phone.trim() && !isValidPhone(phone) ? 'Enter a valid 10-digit phone number.' : null
  const ready = name.trim() && Number.isInteger(n) && n > 0 && !phoneError

  function submit() {
    setError(null)
    start(async () => {
      const r = await addToWaitlist({
        branchId,
        name: name.trim(),
        phone: phone.trim() || undefined,
        partySize: n,
        quotedWaitMinutes: quote.trim() === '' ? null : Number(quote),
      })
      if (r.error) setError(r.error)
      else onAdded()
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-lg border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Add to waitlist</h2>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        <div className="mt-4 space-y-3">
          <div>
            <label className={label}>Name</label>
            <input className={input} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Guests</label>
              <input className={input} type="number" min={1} inputMode="numeric" value={party} onChange={(e) => setParty(e.target.value)} />
            </div>
            <div>
              <label className={label}>Quoted wait (min)</label>
              <input className={input} type="number" min={0} inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value)} />
            </div>
          </div>
          {hint && <p className="-mt-1 text-xs text-muted-foreground">{hint}</p>}
          <div>
            <label className={label}>Phone (to tell them when it&apos;s ready)</label>
            <input className={input} value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))} />
            {phoneError && <p className="mt-1 text-sm text-destructive">{phoneError}</p>}
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <button
            onClick={submit}
            disabled={pending || !ready}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {pending && <Loader2 size={15} className="animate-spin" />} Add party
          </button>
        </div>
      </div>
    </div>
  )
}

function SeatDialog({
  entry,
  tables,
  onClose,
  onSeated,
}: {
  entry: WaitlistItem
  tables: WaitlistTable[]
  onClose: () => void
  onSeated: () => void
}) {
  const [tableId, setTableId] = useState(tables.find((t) => !t.occupied)?.id ?? '')
  const [covers, setCovers] = useState(String(entry.partySize))
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const [pending, start] = useTransition()
  const n = Number(covers)

  function submit(override = false) {
    setError(null)
    start(async () => {
      const r = await seatFromWaitlist({ entryId: entry.id, resourceId: tableId, coverCount: n, overrideReservation: override || undefined })
      if (r.error) {
        setError(r.error)
        setConflict(Boolean(r.reservationConflict))
      } else onSeated()
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-lg border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Seat {entry.name}</h2>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        <div className="mt-4 space-y-3">
          <div>
            <label className={label}>Guests</label>
            <input className={input} type="number" min={1} value={covers} onChange={(e) => setCovers(e.target.value)} />
          </div>
          <div>
            <label className={label}>Table</label>
            <select className={input} value={tableId} onChange={(e) => setTableId(e.target.value)}>
              {tables.map((t) => (
                <option key={t.id} value={t.id} disabled={t.occupied}>
                  {t.name}
                  {t.occupied ? ' — occupied' : ''}
                </option>
              ))}
            </select>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <button
            onClick={() => submit(false)}
            disabled={pending || !tableId || !Number.isInteger(n) || n < 1}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {pending && <Loader2 size={15} className="animate-spin" />} Seat party
          </button>
          {conflict && (
            <button onClick={() => submit(true)} disabled={pending} className="w-full rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50">
              Seat anyway
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function WaitlistPanel({
  branchId,
  entries,
  tables,
}: {
  branchId: string
  entries: WaitlistItem[]
  tables: WaitlistTable[]
}) {
  const router = useRouter()
  const [now, setNow] = useState(() => Date.now())
  const [adding, setAdding] = useState(false)
  const [seating, setSeating] = useState<WaitlistItem | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => clearInterval(id)
  }, [])

  const rows = entries.map((e) => ({ ...e, createdDate: new Date(e.createdAt) }))
  const summary = waitlistSummary(rows.map((r) => ({ createdAt: r.createdDate })), new Date(now))
  const freeCount = tables.filter((t) => !t.occupied).length

  function notify(e: WaitlistItem) {
    start(async () => {
      const r = await notifyWaitlistParty(e.id)
      if (r.error) {
        toast.error(r.error)
        return
      }
      if (r.delivery === 'sent') toast.success(`Texted ${e.name}.`)
      else if (r.whatsappUrl) {
        // No SMS provider yet — open the click-to-chat message instead.
        toast.message(`${e.name} marked notified. SMS isn’t set up, opening WhatsApp…`)
        window.open(r.whatsappUrl, '_blank', 'noopener,noreferrer')
      } else toast.message(`${e.name} marked notified. No phone on file — call them over.`)
      router.refresh()
    })
  }

  function leave(e: WaitlistItem) {
    if (!window.confirm(`Remove ${e.name} from the waitlist?`)) return
    start(async () => {
      const r = await removeFromWaitlist(e.id)
      if (r.error) toast.error(r.error)
      else router.refresh()
    })
  }

  return (
    <aside className="flex max-h-[calc(100vh-7rem)] flex-col overflow-hidden rounded-2xl border bg-card shadow-sm xl:sticky xl:top-6">
      <div className="border-b bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-5 pb-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
              <ListOrdered size={18} />
            </span>
            <div>
              <h2 className="text-base font-semibold leading-tight">Waitlist</h2>
              <p className="text-xs text-muted-foreground">
                {freeCount} {freeCount === 1 ? 'table' : 'tables'} free now
              </p>
            </div>
          </div>
          <button
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary-hover"
          >
            <Plus size={14} /> Add
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border bg-card/70 px-3 py-2">
            <div className="text-xl font-semibold tabular-nums leading-none">{summary.count}</div>
            <div className="mt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Waiting</div>
          </div>
          <div className="rounded-xl border bg-card/70 px-3 py-2">
            <div className="text-xl font-semibold tabular-nums leading-none">
              {summary.longestMinutes}
              <span className="ml-0.5 text-sm font-medium text-muted-foreground">m</span>
            </div>
            <div className="mt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Longest wait</div>
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Users size={20} />
          </span>
          <p className="text-sm font-medium">Nobody waiting</p>
          <p className="max-w-[16rem] text-xs text-muted-foreground">
            When the room is full, add a walk-in party with an estimated wait.
          </p>
        </div>
      ) : (
        <ul className="flex-1 space-y-2 overflow-y-auto p-3">
          {rows.map((r, i) => {
            const waited = waitedMinutes(r.createdDate, new Date(now))
            const over = isOverQuote(r.quotedWaitMinutes, r.createdDate, new Date(now))
            const notified = r.status === 'notified'
            return (
              <li
                key={r.id}
                className={`rounded-xl border p-3 transition-colors ${notified ? 'border-emerald-500/30 bg-emerald-500/5' : 'bg-background hover:bg-muted/40'}`}
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums text-muted-foreground">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{r.name}</span>
                      {notified && (
                        <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Notified
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Users size={12} /> {r.partySize}</span>
                      <span className={`inline-flex items-center gap-1 ${over ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}`}>
                        <Clock3 size={12} /> {waited}m{r.quotedWaitMinutes !== null ? ` / ${r.quotedWaitMinutes}m` : ''}
                      </span>
                      {r.phone && <span className="inline-flex items-center gap-1"><Phone size={11} /> {r.phone}</span>}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-1.5">
                  <button
                    onClick={() => setSeating(r)}
                    disabled={pending}
                    className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                  >
                    Seat
                  </button>
                  <button
                    onClick={() => notify(r)}
                    disabled={pending}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:bg-muted disabled:opacity-50"
                  >
                    <BellRing size={13} />
                    {notified ? 'Again' : 'Notify'}
                  </button>
                  <button
                    onClick={() => leave(r)}
                    disabled={pending}
                    aria-label={`Remove ${r.name}`}
                    title="Left"
                    className="rounded-lg border p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                  >
                    <X size={14} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {adding && (
        <AddDialog
          branchId={branchId}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            toast.success('Added to the waitlist.')
            router.refresh()
          }}
        />
      )}
      {seating && (
        <SeatDialog
          entry={seating}
          tables={tables}
          onClose={() => setSeating(null)}
          onSeated={() => {
            setSeating(null)
            toast.success(`${seating.name} seated.`)
            router.refresh()
          }}
        />
      )}
    </aside>
  )
}
