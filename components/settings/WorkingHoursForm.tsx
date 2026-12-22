'use client'

import { TimeInput } from '@/components/ui/TimeInput'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Moon, Sun } from 'lucide-react'
import { saveWorkingHours } from '@/lib/actions/resources'
import { SaveBar, SettingsCard } from '@/components/settings/SettingsCard'

type Day = { dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean; open24h: boolean }

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
// Shown Monday-first; dayOfWeek values (0 = Sunday) are unchanged.
const ORDER = [1, 2, 3, 4, 5, 6, 0]

// Borderless selects: the wrapper draws one pill around hour : minute AM/PM.
const timeSelect =
  'w-9 cursor-pointer appearance-none bg-transparent py-1.5 text-center text-sm font-medium tabular-nums text-foreground outline-none'

function minutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** "12h", "9h 30m" for an open/close pair; null if the pair isn't a valid span. */
function duration(d: Day): string | null {
  const span = minutes(d.closeTime) - minutes(d.openTime)
  if (!Number.isFinite(span) || span <= 0) return null
  const h = Math.floor(span / 60)
  const m = span % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

function sameHours(a: Day, b: Day): boolean {
  return a.openTime === b.openTime && a.closeTime === b.closeTime && a.isClosed === b.isClosed && a.open24h === b.open24h
}

function TimePill({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-border bg-background px-2 shadow-sm transition focus-within:border-primary focus-within:ring-2 focus-within:ring-ring hover:border-primary/40">
      <TimeInput aria-label={label} className={timeSelect} value={value} onChange={onChange} />
    </div>
  )
}

export function WorkingHoursForm({ branchId, initialDays }: { branchId: string; initialDays: Day[] }) {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>(initialDays)
  const [savedDays, setSavedDays] = useState<Day[]>(initialDays)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()

  const byDow = useMemo(() => new Map(days.map((d) => [d.dayOfWeek, d])), [days])
  const dirty = useMemo(() => {
    const s = new Map(savedDays.map((d) => [d.dayOfWeek, d]))
    return days.some((d) => !sameHours(d, s.get(d.dayOfWeek) as Day))
  }, [days, savedDays])
  const openCount = days.filter((d) => !d.isClosed).length

  function update(dow: number, patch: Partial<Day>) {
    setDays((ds) => ds.map((d) => (d.dayOfWeek === dow ? { ...d, ...patch } : d)))
    setSaved(false)
    setError(null)
  }

  function submit() {
    setError(null)
    start(async () => {
      const r = await saveWorkingHours({ branchId, days })
      if (r.error) setError(r.error)
      else {
        setSaved(true)
        setSavedDays(days)
        router.refresh()
      }
    })
  }

  return (
    <SettingsCard
      icon={CalendarClock}
      title="Opening hours"
      description={`Set when you take bookings, day by day. Open ${openCount} of 7 days.`}
      footer={
        <SaveBar
          onSave={submit}
          disabled={!dirty}
          pending={pending}
          saved={saved}
          error={error}
          label="Save hours"
        />
      }
    >
      <ul className="space-y-2">
        {ORDER.map((dow) => {
          const d = byDow.get(dow)
          if (!d) return null
          const closed = d.isClosed
          const span = !closed && !d.open24h ? duration(d) : null
          return (
            <li
              key={dow}
              className={`grid items-center gap-3 rounded-xl border px-4 py-3 transition sm:grid-cols-[minmax(0,1fr)_20rem_3.25rem] sm:gap-4 ${
                closed ? 'border-transparent bg-muted/50' : 'border-border bg-background hover:border-primary/30'
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={!closed}
                  aria-label={`${DOW[dow]} open`}
                  onClick={() => update(dow, { isClosed: !closed, open24h: false })}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    closed ? 'bg-muted-foreground/30' : 'bg-primary'
                  }`}
                >
                  <span
                    className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${
                      closed ? 'translate-x-0.5' : 'translate-x-5'
                    }`}
                  />
                </button>
                <div className="min-w-0">
                  <p className={`text-sm font-semibold leading-5 ${closed ? 'text-muted-foreground' : ''}`}>{DOW[dow]}</p>
                  <p className="text-xs text-muted-foreground">
                    {closed ? 'Closed' : d.open24h ? 'Open all day' : span ? `${span} open` : 'Check times'}
                  </p>
                </div>
              </div>

              {!closed && (
                <>
                  <div className="flex items-center gap-2">
                    {d.open24h ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary">
                        <Sun size={14} aria-hidden /> Open 24 hours
                      </span>
                    ) : (
                      <>
                        <TimePill
                          label={`${DOW[dow]} opening time`}
                          value={d.openTime}
                          onChange={(v) => update(dow, { openTime: v })}
                        />
                        <span className="text-xs text-muted-foreground" aria-hidden>
                          to
                        </span>
                        <TimePill
                          label={`${DOW[dow]} closing time`}
                          value={d.closeTime}
                          onChange={(v) => update(dow, { closeTime: v })}
                        />
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-pressed={d.open24h}
                    onClick={() => update(dow, { open24h: !d.open24h })}
                    className={`inline-flex w-fit items-center justify-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition sm:justify-self-end focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      d.open24h
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    24h
                  </button>
                </>
              )}
              {closed && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-2">
                  <Moon size={13} aria-hidden /> Not taking bookings
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </SettingsCard>
  )
}
