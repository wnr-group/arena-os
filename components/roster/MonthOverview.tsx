'use client'

import type { BoardShift } from '@/lib/roster/data'
import { dateParts } from './roster-ui'

/** Month overview: how many are working / off / clashing each day. Click a day to open it. */
export function MonthOverview({
  days,
  anchor,
  today,
  shifts,
  onPick,
}: {
  days: string[]
  anchor: string
  today: string
  shifts: BoardShift[]
  onPick?: (date: string) => void
}) {
  const month = anchor.slice(0, 7)
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
      <div className="grid min-w-[40rem] grid-cols-7 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="border-b border-border py-2">{d}</div>)}
      </div>
      <div className="grid min-w-[40rem] grid-cols-7">
        {days.map((d) => {
          const here = shifts.filter((s) => s.shiftDate === d && s.status === 'scheduled')
          const working = new Set(here.filter((s) => s.kind === 'work').map((s) => s.membershipId)).size
          const off = here.filter((s) => s.kind === 'weekly_off').length
          const conflicts = here.filter((s) => s.conflict).length
          const inMonth = d.startsWith(month)
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick?.(d)}
              aria-label={`${d}: ${working} working, ${off} off${conflicts ? `, ${conflicts} conflicts` : ''}`}
              className={`min-h-24 border-b border-r border-border p-2 text-left transition hover:bg-muted/50 ${inMonth ? '' : 'bg-muted/30 text-muted-foreground'} ${d === today ? 'bg-primary/5' : ''}`}
            >
              <span className="text-sm font-semibold">{dateParts(d).day}</span>
              {here.length === 0 ? (
                <span className="mt-2 block text-xs text-muted-foreground/60">—</span>
              ) : (
                <span className="mt-1 block space-y-0.5 text-xs">
                  <span className="block text-emerald-700">{working} working</span>
                  {off > 0 && <span className="block text-muted-foreground">{off} off</span>}
                  {conflicts > 0 && <span className="block text-amber-700">{conflicts} in conflict</span>}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
