'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, CalendarClock, Check, Loader2, X } from 'lucide-react'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useBodyScrollLock } from '@/lib/hooks/useBodyScrollLock'
import { cn } from '@/lib/utils/cn'
import {
  assignDemoRepresentative,
  closeDemo,
  getDemoSlots,
  saveDemoNotes,
  scheduleDemo,
} from '@/lib/actions/demo-bookings'
import { NEXT_STATUSES, type DemoStatus } from '@/lib/demo/constants'

export type RepOption = { id: string; label: string }

const FIELD = 'h-9 rounded-lg border bg-card px-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'
const BTN = 'inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50'

function twelveHour(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** Everything an admin can do to one demo request. Each action re-validates on the server; this is only the controls. */
export function DemoActions({
  bookingId,
  status,
  representativeId,
  reps,
  notes,
  minDate,
  maxDate,
  currentDate,
}: {
  bookingId: string
  status: DemoStatus
  representativeId: string | null
  reps: RepOption[]
  notes: string
  /** YYYY-MM-DD bounds in the demo timezone. */
  minDate: string
  maxDate: string
  /** The demo's current date, to prefill a reschedule. */
  currentDate: string | null
}) {
  const router = useRouter()
  const confirm = useConfirm()
  const [error, setError] = useState<string | null>(null)
  const [scheduling, setScheduling] = useState(false)
  const [pending, startTransition] = useTransition()

  const next = NEXT_STATUSES[status]
  const canSchedule = next.includes('confirmed') || next.includes('rescheduled')
  const isOpen = status === 'pending' || status === 'confirmed' || status === 'rescheduled'

  async function close(to: 'cancelled' | 'completed' | 'no_show') {
    const copy = {
      cancelled: { title: 'Cancel this demo?', description: 'The slot is released straight away and the request is closed. This cannot be undone.', confirmText: 'Cancel demo', variant: 'destructive' as const },
      completed: { title: 'Mark this demo as completed?', description: 'The request is closed and no longer holds a slot.', confirmText: 'Mark completed', variant: 'default' as const },
      no_show: { title: 'Mark as no-show?', description: 'The customer did not join. The request is closed and the slot is released.', confirmText: 'Mark no-show', variant: 'destructive' as const },
    }[to]
    setError(null)
    await confirm({
      ...copy,
      onConfirm: async () => {
        const r = await closeDemo({ bookingId, to })
        if (r.error) setError(r.error)
        else router.refresh()
      },
    })
  }

  function assign(id: string) {
    setError(null)
    startTransition(async () => {
      const r = await assignDemoRepresentative({ bookingId, representativeId: id })
      if (r.error) setError(r.error)
      else router.refresh()
    })
  }

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {isOpen ? (
        <div className="flex flex-wrap gap-2">
          {canSchedule && (
            <button type="button" onClick={() => setScheduling(true)} className={cn(BTN, 'border-primary bg-primary text-primary-foreground hover:opacity-90')}>
              <CalendarClock size={15} aria-hidden />
              {status === 'pending' ? 'Confirm & schedule' : 'Reschedule'}
            </button>
          )}
          {next.includes('completed') && (
            <button type="button" onClick={() => close('completed')} className={cn(BTN, 'bg-card hover:bg-muted')}>
              Mark completed
            </button>
          )}
          {next.includes('no_show') && (
            <button type="button" onClick={() => close('no_show')} className={cn(BTN, 'bg-card hover:bg-muted')}>
              Mark no-show
            </button>
          )}
          {next.includes('cancelled') && (
            <button type="button" onClick={() => close('cancelled')} className={cn(BTN, 'bg-card text-destructive hover:bg-destructive/10')}>
              Cancel demo
            </button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">This request is closed. Its schedule, representative and history are kept for reference.</p>
      )}

      {isOpen && (
        <label className="block text-xs font-medium text-muted-foreground">
          Assigned representative
          <span className="mt-1 flex items-center gap-2">
            <select value={representativeId ?? ''} disabled={pending} onChange={(e) => e.target.value && assign(e.target.value)} className={cn(FIELD, 'w-full max-w-xs')}>
              <option value="" disabled>
                Unassigned
              </option>
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            {pending && <Loader2 size={15} className="animate-spin text-muted-foreground" aria-hidden />}
          </span>
        </label>
      )}

      <NotesEditor bookingId={bookingId} initial={notes} />

      {scheduling && (
        <ScheduleDialog
          bookingId={bookingId}
          title={status === 'pending' ? 'Confirm & schedule demo' : 'Reschedule demo'}
          reps={reps}
          defaultRep={representativeId ?? reps[0]?.id ?? ''}
          minDate={minDate}
          maxDate={maxDate}
          defaultDate={currentDate && currentDate >= minDate ? currentDate : minDate}
          onClose={() => setScheduling(false)}
          onDone={() => {
            setScheduling(false)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}

function NotesEditor({ bookingId, initial }: { bookingId: string; initial: string }) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, startTransition] = useTransition()
  const dirty = value.trim() !== initial.trim()

  function save() {
    setError(null)
    setSaved(false)
    startTransition(async () => {
      const r = await saveDemoNotes({ bookingId, notes: value })
      if (r.error) setError(r.error)
      else {
        setSaved(true)
        router.refresh()
      }
    })
  }

  return (
    <div>
      <label htmlFor="demo-notes" className="text-xs font-medium text-muted-foreground">
        Internal notes <span className="font-normal">(never shown to the customer)</span>
      </label>
      <textarea
        id="demo-notes"
        rows={4}
        maxLength={4000}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          setSaved(false)
        }}
        placeholder="Call outcome, requirements, follow-ups…"
        className="mt-1 w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
      />
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={save} disabled={pending || !dirty} className={cn(BTN, 'bg-card hover:bg-muted')}>
          {pending && <Loader2 size={14} className="animate-spin" aria-hidden />}
          Save notes
        </button>
        {saved && !dirty && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
            <Check size={13} aria-hidden /> Saved
          </span>
        )}
        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>
    </div>
  )
}

function ScheduleDialog({
  bookingId,
  title,
  reps,
  defaultRep,
  minDate,
  maxDate,
  defaultDate,
  onClose,
  onDone,
}: {
  bookingId: string
  title: string
  reps: RepOption[]
  defaultRep: string
  minDate: string
  maxDate: string
  defaultDate: string
  onClose: () => void
  onDone: () => void
}) {
  useBodyScrollLock()
  const [rep, setRep] = useState(defaultRep)
  const [date, setDate] = useState(defaultDate)
  const [slots, setSlots] = useState<{ time: string }[] | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (!rep || !date) return
    let stale = false
    setLoading(true)
    setTime(null)
    setError(null)
    getDemoSlots({ date, representativeId: rep, bookingId }).then((r) => {
      if (stale) return
      setLoading(false)
      if (r.error) {
        setSlots([])
        setError(r.error)
      } else setSlots(r.slots ?? [])
    })
    return () => {
      stale = true
    }
  }, [rep, date, bookingId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !pending && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, pending])

  function submit() {
    if (!time) return
    setError(null)
    startTransition(async () => {
      const r = await scheduleDemo({ bookingId, representativeId: rep, date, time, note: note.trim() || undefined })
      if (r.error) setError(r.error)
      else onDone()
    })
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="schedule-title" onClick={() => !pending && onClose()} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border bg-card p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="schedule-title" className="text-lg font-bold">{title}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Pick a real appointment. Only free slots inside your availability rules are listed.</p>
          </div>
          <button type="button" onClick={onClose} disabled={pending} aria-label="Close" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted">
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-medium text-muted-foreground">
            Representative
            <select value={rep} onChange={(e) => setRep(e.target.value)} className={cn(FIELD, 'mt-1 w-full')}>
              {reps.length === 0 && <option value="">No team members</option>}
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-muted-foreground">
            Date
            <input type="date" value={date} min={minDate} max={maxDate} onChange={(e) => e.target.value && setDate(e.target.value)} className={cn(FIELD, 'mt-1 w-full')} />
          </label>
        </div>

        <div className="mt-4">
          <p className="text-xs font-medium text-muted-foreground">Available times (IST)</p>
          <div className="mt-2 min-h-16" aria-live="polite">
            {loading || slots === null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 size={14} className="animate-spin" aria-hidden /> Checking availability…
              </p>
            ) : slots.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
                No free slots on this date for this representative. Try another date, or check Availability settings.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Available times">
                {slots.map((s) => (
                  <button
                    key={s.time}
                    type="button"
                    role="radio"
                    aria-checked={time === s.time}
                    onClick={() => setTime(s.time)}
                    className={cn('rounded-lg border px-2 py-2 text-sm font-semibold tabular-nums transition', time === s.time ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary/50 hover:bg-muted')}
                  >
                    {twelveHour(s.time)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <label className="mt-4 block text-xs font-medium text-muted-foreground">
          Note for the history <span className="font-normal">(optional)</span>
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Customer asked to move to evening" className={cn(FIELD, 'mt-1 w-full')} />
        </label>

        {error && (
          <p role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={cn(BTN, 'bg-card hover:bg-muted')}>
            Close
          </button>
          <button type="button" onClick={submit} disabled={pending || !time || !rep} className={cn(BTN, 'border-primary bg-primary text-primary-foreground hover:opacity-90')}>
            {pending && <Loader2 size={14} className="animate-spin" aria-hidden />}
            {time ? `Confirm ${twelveHour(time)}` : 'Pick a time'}
          </button>
        </div>
      </div>
    </div>
  )
}
