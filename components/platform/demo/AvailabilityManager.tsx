'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Check, Loader2, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { SectionCard } from '@/components/platform/ui/primitives'
import {
  addDemoBlockedDate,
  addDemoBlockedSlot,
  removeDemoBlockedDate,
  removeDemoBlockedSlot,
  saveDemoRepHours,
  saveDemoSettings,
} from '@/lib/actions/demo-bookings'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const FIELD = 'h-9 rounded-lg border bg-card px-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'
const BTN = 'inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50'

type Settings = {
  timezone: string
  workingDays: number[]
  workStart: string
  workEnd: string
  durationMinutes: number
  bufferMinutes: number
  minNoticeHours: number
  maxAdvanceDays: number
}
type BlockedDate = { id: string; date: string; reason: string | null }
type BlockedSlot = { id: string; date: string; start: string; end: string; reason: string | null }
type Rep = { id: string; label: string; hours: { dayOfWeek: number; start: string; end: string }[] }

function useRun() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  function run(fn: () => Promise<{ error?: string }>, success: string, after?: () => void) {
    setError(null)
    setOk(null)
    startTransition(async () => {
      const r = await fn()
      if (r.error) setError(r.error)
      else {
        setOk(success)
        after?.()
        router.refresh()
      }
    })
  }
  return { run, pending, error, ok }
}

function Feedback({ error, ok }: { error: string | null; ok: string | null }) {
  if (error)
    return (
      <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-destructive">
        <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />
        {error}
      </p>
    )
  if (ok)
    return (
      <p role="status" className="mt-3 flex items-center gap-1.5 text-sm font-medium text-success">
        <Check size={14} aria-hidden /> {ok}
      </p>
    )
  return null
}

export function AvailabilityManager({
  settings,
  blockedDates,
  blockedSlots,
  reps,
  today,
}: {
  settings: Settings
  blockedDates: BlockedDate[]
  blockedSlots: BlockedSlot[]
  reps: Rep[]
  today: string
}) {
  return (
    <div className="space-y-6">
      <RulesForm settings={settings} />
      <div className="grid gap-6 lg:grid-cols-2">
        <BlockedDates items={blockedDates} today={today} />
        <BlockedSlots items={blockedSlots} today={today} />
      </div>
      <RepHours reps={reps} />
    </div>
  )
}

function RulesForm({ settings }: { settings: Settings }) {
  const { run, pending, error, ok } = useRun()
  const [days, setDays] = useState(settings.workingDays)
  const [start, setStart] = useState(settings.workStart)
  const [end, setEnd] = useState(settings.workEnd)
  const [duration, setDuration] = useState(String(settings.durationMinutes))
  const [buffer, setBuffer] = useState(String(settings.bufferMinutes))
  const [notice, setNotice] = useState(String(settings.minNoticeHours))
  const [horizon, setHorizon] = useState(String(settings.maxAdvanceDays))

  const num = (v: string) => (v.trim() === '' ? NaN : Number(v))

  function save() {
    run(
      () =>
        saveDemoSettings({
          workingDays: days,
          workStart: start,
          workEnd: end,
          durationMinutes: num(duration),
          bufferMinutes: num(buffer),
          minNoticeHours: num(notice),
          maxAdvanceDays: num(horizon),
        }),
      'Availability rules saved.',
    )
  }

  const numField = (label: string, hint: string, value: string, set: (v: string) => void, min: number, max: number) => (
    <label className="block text-xs font-medium text-muted-foreground">
      {label}
      <input type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => set(e.target.value)} className={cn(FIELD, 'mt-1 w-full')} />
      <span className="mt-1 block font-normal">{hint}</span>
    </label>
  )

  return (
    <SectionCard title="Booking rules" description={`Times are in ${settings.timezone === 'Asia/Kolkata' ? 'IST (Asia/Kolkata)' : settings.timezone}. These rules apply to every representative unless they have their own hours below.`}>
      <div className="space-y-5 p-5">
        <fieldset>
          <legend className="text-xs font-medium text-muted-foreground">Working days</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {DAYS.map((d, i) => {
              const on = days.includes(i)
              return (
                <button
                  key={d}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => setDays((cur) => (on ? cur.filter((x) => x !== i) : [...cur, i].sort()))}
                  className={cn('h-9 w-14 rounded-lg border text-sm font-semibold transition', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:bg-muted')}
                >
                  {d}
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block text-xs font-medium text-muted-foreground">
            Working hours start
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={cn(FIELD, 'mt-1 w-full')} />
          </label>
          <label className="block text-xs font-medium text-muted-foreground">
            Working hours end
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={cn(FIELD, 'mt-1 w-full')} />
          </label>
          {numField('Demo duration (minutes)', '15 by default.', duration, setDuration, 5, 240)}
          {numField('Buffer between demos (minutes)', 'Gap kept after every demo.', buffer, setBuffer, 0, 120)}
          {numField('Minimum notice (hours)', 'How soon before a demo it can be booked.', notice, setNotice, 0, 720)}
          {numField('Booking window (days ahead)', 'How far ahead demos can be booked.', horizon, setHorizon, 1, 365)}
        </div>

        <div>
          <button type="button" onClick={save} disabled={pending} className={cn(BTN, 'border-primary bg-primary text-primary-foreground hover:opacity-90')}>
            {pending && <Loader2 size={14} className="animate-spin" aria-hidden />}
            Save rules
          </button>
          <p className="mt-2 text-xs text-muted-foreground">Changes apply to new scheduling only; demos already confirmed keep their time.</p>
          <Feedback error={error} ok={ok} />
        </div>
      </div>
    </SectionCard>
  )
}

function BlockedDates({ items, today }: { items: BlockedDate[]; today: string }) {
  const { run, pending, error, ok } = useRun()
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')

  return (
    <SectionCard title="Blocked dates" description="Whole days with no demos, such as holidays.">
      <div className="p-5">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-muted-foreground">
            Date
            <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={cn(FIELD, 'mt-1 block')} />
          </label>
          <label className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
            Reason (optional)
            <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Diwali" className={cn(FIELD, 'mt-1 block w-full')} />
          </label>
          <button
            type="button"
            disabled={pending || !date}
            onClick={() => run(() => addDemoBlockedDate({ date, reason }), 'Date blocked.', () => { setDate(''); setReason('') })}
            className={cn(BTN, 'bg-card hover:bg-muted')}
          >
            <Plus size={14} aria-hidden /> Block
          </button>
        </div>
        <Feedback error={error} ok={ok} />
        <ul className="mt-4 divide-y rounded-lg border">
          {items.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No blocked dates.</li>}
          {items.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{d.date}</span>
                {d.reason && <span className="ml-2 text-muted-foreground">{d.reason}</span>}
              </span>
              <button type="button" aria-label={`Unblock ${d.date}`} disabled={pending} onClick={() => run(() => removeDemoBlockedDate({ id: d.id }), 'Date unblocked.')} className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}

function BlockedSlots({ items, today }: { items: BlockedSlot[]; today: string }) {
  const { run, pending, error, ok } = useRun()
  const [date, setDate] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [reason, setReason] = useState('')

  return (
    <SectionCard title="Blocked time slots" description="A time range on one date with no demos, such as a team meeting.">
      <div className="p-5">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-muted-foreground">
            Date
            <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={cn(FIELD, 'mt-1 block')} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            From
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={cn(FIELD, 'mt-1 block')} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            To
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={cn(FIELD, 'mt-1 block')} />
          </label>
          <label className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
            Reason (optional)
            <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className={cn(FIELD, 'mt-1 block w-full')} />
          </label>
          <button
            type="button"
            disabled={pending || !date || !start || !end}
            onClick={() => run(() => addDemoBlockedSlot({ date, start, end, reason }), 'Time slot blocked.', () => { setDate(''); setStart(''); setEnd(''); setReason('') })}
            className={cn(BTN, 'bg-card hover:bg-muted')}
          >
            <Plus size={14} aria-hidden /> Block
          </button>
        </div>
        <Feedback error={error} ok={ok} />
        <ul className="mt-4 divide-y rounded-lg border">
          {items.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No blocked time slots.</li>}
          {items.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{s.date}</span>
                <span className="ml-2 tabular-nums">{s.start}–{s.end}</span>
                {s.reason && <span className="ml-2 text-muted-foreground">{s.reason}</span>}
              </span>
              <button type="button" aria-label={`Unblock ${s.date} ${s.start}`} disabled={pending} onClick={() => run(() => removeDemoBlockedSlot({ id: s.id }), 'Time slot unblocked.')} className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}

function RepHours({ reps }: { reps: Rep[] }) {
  return (
    <SectionCard title="Representative availability" description="Each team member follows the booking rules above unless you give them their own weekly hours. Their own hours replace the working days and hours, not the blocked dates.">
      <ul className="divide-y">
        {reps.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">No platform team members yet.</li>}
        {reps.map((r) => (
          <RepRow key={r.id} rep={r} />
        ))}
      </ul>
    </SectionCard>
  )
}

function RepRow({ rep }: { rep: Rep }) {
  const { run, pending, error, ok } = useRun()
  const [rows, setRows] = useState(rep.hours)
  const custom = rows.length > 0

  const update = (i: number, patch: Partial<Rep['hours'][number]>) => setRows((cur) => cur.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold">{rep.label}</p>
          <p className="text-xs text-muted-foreground">{custom ? 'Has their own weekly hours' : 'Follows the booking rules'}</p>
        </div>
        <button type="button" onClick={() => setRows((cur) => [...cur, { dayOfWeek: 1, start: '10:00', end: '18:00' }])} className={cn(BTN, 'bg-card py-1.5 hover:bg-muted')}>
          <Plus size={14} aria-hidden /> Add hours
        </button>
      </div>

      {rows.length > 0 && (
        <ul className="mt-3 space-y-2">
          {rows.map((h, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <select aria-label="Day" value={h.dayOfWeek} onChange={(e) => update(i, { dayOfWeek: Number(e.target.value) })} className={FIELD}>
                {DAYS.map((d, di) => (
                  <option key={d} value={di}>{d}</option>
                ))}
              </select>
              <input aria-label="From" type="time" value={h.start} onChange={(e) => update(i, { start: e.target.value })} className={FIELD} />
              <span className="text-muted-foreground">to</span>
              <input aria-label="To" type="time" value={h.end} onChange={(e) => update(i, { end: e.target.value })} className={FIELD} />
              <button type="button" aria-label="Remove hours" onClick={() => setRows((cur) => cur.filter((_, idx) => idx !== i))} className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center gap-3">
        <button type="button" disabled={pending} onClick={() => run(() => saveDemoRepHours({ representativeId: rep.id, hours: rows }), rows.length ? 'Hours saved.' : 'Now following the booking rules.')} className={cn(BTN, 'bg-card py-1.5 hover:bg-muted')}>
          {pending && <Loader2 size={14} className="animate-spin" aria-hidden />}
          {rows.length === 0 && rep.hours.length > 0 ? 'Use booking rules' : 'Save hours'}
        </button>
      </div>
      <Feedback error={error} ok={ok} />
    </li>
  )
}
