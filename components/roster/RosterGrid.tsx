'use client'

import { useState } from 'react'
import { AlertTriangle, Plus, Repeat } from 'lucide-react'
import { ROLE_LABELS, type MemberRole } from '@/lib/auth/roles'
import type { BoardMember, BoardShift } from '@/lib/roster/data'
import { dateParts, initials, shiftStyle, timeRange } from './roster-ui'

type Props = {
  days: string[]
  today: string
  members: BoardMember[]
  shifts: BoardShift[]
  /** Managers can add and edit; everyone else gets a read-only view of their own schedule. */
  canEdit: boolean
  onAdd?: (membershipId: string, date: string) => void
  onEdit?: (shift: BoardShift) => void
}

function ShiftCard({ s, onClick }: { s: BoardShift; onClick?: () => void }) {
  const off = s.kind === 'weekly_off'
  const body = (
    <>
      <span className="flex items-start justify-between gap-1">
        <span className="min-w-0 truncate text-[13px] font-semibold leading-tight">{off ? 'Weekly off' : s.name || 'Shift'}</span>
        <span className="flex shrink-0 items-center gap-1">
          {s.recurringScheduleId && s.status === 'scheduled' && <Repeat size={12} aria-label="From a recurring schedule" />}
          {s.conflict && s.status === 'scheduled' && (
            <AlertTriangle size={13} className="text-amber-600" aria-label="Overlaps another shift" />
          )}
        </span>
      </span>
      {!off && <span className="mt-0.5 block text-xs tabular-nums">{timeRange(s)}</span>}
      {s.status === 'cancelled' && <span className="mt-0.5 block text-[11px] font-medium uppercase tracking-wide">Cancelled</span>}
    </>
  )
  const cls = `block w-full rounded-lg border px-2 py-1.5 text-left ${shiftStyle(s)} ${s.status === 'cancelled' ? 'line-through decoration-1' : ''}`
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} transition hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function EmptyCell({ canEdit, name, date, onAdd }: { canEdit: boolean; name: string; date: string; onAdd?: () => void }) {
  if (!canEdit) return <span className="block px-1 py-2 text-xs text-muted-foreground/60">Unassigned</span>
  return (
    <button
      type="button"
      onClick={onAdd}
      aria-label={`Add shift for ${name} on ${date}`}
      className="group flex h-full min-h-[3.25rem] w-full items-center justify-center rounded-lg border border-dashed border-transparent text-xs text-muted-foreground/60 transition hover:border-border hover:bg-muted/50 focus-visible:border-primary"
    >
      <span className="group-hover:hidden group-focus-visible:hidden">Unassigned</span>
      <Plus size={16} className="hidden group-hover:block group-focus-visible:block" />
    </button>
  )
}

/**
 * The employee-wise week: employees down the side, days across the top. The
 * employee column and day header stay put while scrolling. Below `md` it
 * becomes a one-day list with a day picker, so nothing needs horizontal scroll
 * on a phone.
 */
export function RosterGrid({ days, today, members, shifts, canEdit, onAdd, onEdit }: Props) {
  const [mobileDay, setMobileDay] = useState(days.includes(today) ? today : days[0])
  const cell = (memberId: string, date: string) => shifts.filter((s) => s.membershipId === memberId && s.shiftDate === date)

  if (members.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card px-6 py-12 text-center">
        <p className="text-base font-medium">No employees to schedule</p>
        <p className="mt-1 text-sm text-muted-foreground">No active employees match these filters for this branch.</p>
      </div>
    )
  }

  return (
    <>
      {/* desktop / tablet */}
      <div className="hidden max-h-[70vh] overflow-auto rounded-2xl border border-border bg-card shadow-sm md:block">
        <table className="w-full min-w-[56rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 w-52 border-b border-r border-border bg-card px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Employee
              </th>
              {days.map((d) => {
                const p = dateParts(d)
                const isToday = d === today
                return (
                  <th key={d} scope="col" className={`sticky top-0 z-20 border-b border-border px-2 py-2 text-center ${isToday ? 'bg-primary/5' : 'bg-card'}`}>
                    <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{p.weekday}</span>
                    <span className={`mx-auto mt-0.5 inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-sm font-semibold ${isToday ? 'bg-primary text-primary-foreground' : ''}`}>
                      {p.day}
                    </span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <th scope="row" className="sticky left-0 z-10 border-b border-r border-border bg-card px-4 py-2 text-left font-normal">
                  <span className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground" aria-hidden>
                      {initials(m.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[m.role as MemberRole] ?? m.role}</span>
                    </span>
                  </span>
                </th>
                {days.map((d) => {
                  const here = cell(m.id, d)
                  return (
                    <td key={d} className={`min-w-[8.5rem] border-b border-border p-1.5 align-top ${d === today ? 'bg-primary/5' : ''}`}>
                      <div className="space-y-1">
                        {here.length === 0 ? (
                          <EmptyCell canEdit={canEdit} name={m.name} date={d} onAdd={() => onAdd?.(m.id, d)} />
                        ) : (
                          here.map((s) => <ShiftCard key={s.id} s={s} onClick={canEdit ? () => onEdit?.(s) : undefined} />)
                        )}
                        {canEdit && here.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onAdd?.(m.id, d)}
                            aria-label={`Add another shift for ${m.name} on ${d}`}
                            className="flex w-full items-center justify-center rounded-md py-0.5 text-muted-foreground/50 hover:bg-muted hover:text-foreground"
                          >
                            <Plus size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* phone: one day at a time */}
      <div className="md:hidden">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-2" role="tablist" aria-label="Day">
          {days.map((d) => {
            const p = dateParts(d)
            const active = d === mobileDay
            return (
              <button
                key={d}
                role="tab"
                aria-selected={active}
                onClick={() => setMobileDay(d)}
                className={`flex min-h-12 min-w-14 flex-col items-center justify-center rounded-xl border px-2 py-1 text-xs ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'}`}
              >
                <span className="font-medium">{p.weekday}</span>
                <span className="text-base font-semibold leading-none">{p.day}</span>
              </button>
            )
          })}
        </div>
        <ul className="mt-2 space-y-2">
          {members.map((m) => {
            const here = cell(m.id, mobileDay)
            return (
              <li key={m.id} className="rounded-xl border border-border bg-card p-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground" aria-hidden>
                    {initials(m.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{m.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[m.role as MemberRole] ?? m.role}</p>
                  </div>
                  {canEdit && (
                    <button type="button" onClick={() => onAdd?.(m.id, mobileDay)} aria-label={`Add shift for ${m.name}`} className="flex h-10 w-10 items-center justify-center rounded-lg border border-border">
                      <Plus size={16} />
                    </button>
                  )}
                </div>
                <div className="mt-2 space-y-1.5">
                  {here.length === 0 ? (
                    <p className="text-xs text-muted-foreground/70">Unassigned</p>
                  ) : (
                    here.map((s) => <ShiftCard key={s.id} s={s} onClick={canEdit ? () => onEdit?.(s) : undefined} />)
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
