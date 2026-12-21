'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Settings2,
  UserX,
  Users,
  CalendarCheck,
  Users2,
} from 'lucide-react'
import { btn } from '@/lib/ui/button'
import { ROLE_LABELS, type MemberRole } from '@/lib/auth/roles'
import type { RosterBoard as BoardData, BoardShift } from '@/lib/roster/data'
import { BulkDialog } from './BulkDialog'
import { RosterGrid } from './RosterGrid'
import { ShiftPanel, type ShiftPanelState } from './ShiftPanel'
import { TemplatesPanel } from './TemplatesPanel'
import { MonthOverview } from './MonthOverview'
import { fieldInput, okBox, rangeLabel } from './roster-ui'

export type RosterView = 'week' | 'month' | 'day'
type Panel = null | { kind: 'shift'; state: ShiftPanelState } | { kind: 'templates' } | { kind: 'bulk' }

type Props = {
  board: BoardData
  view: RosterView
  anchor: string
  days: string[]
  weekStart: string
  today: string
  prev: string
  next: string
  canEdit: boolean
  exportHref: string | null
}

function Metric({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: number; tone?: 'warn' }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon size={14} aria-hidden /> {label}
      </div>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone === 'warn' && value > 0 ? 'text-amber-700' : ''}`}>{value}</p>
    </div>
  )
}

/**
 * The roster screen. Date, view and branch live in the URL (the server reads
 * the data for that range); search and the role / shift filters are applied
 * here, instantly, to what is already loaded.
 */
export function RosterBoard({ board, view, anchor, days, weekStart, today, prev, next, canEdit, exportHref }: Props) {
  const router = useRouter()
  const [panel, setPanel] = useState<Panel>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('')
  const [templateFilter, setTemplateFilter] = useState('')

  const go = (params: Record<string, string | undefined>) => {
    const sp = new URLSearchParams()
    const merged = { date: anchor, view, branch: board.branch.id, ...params }
    for (const [k, v] of Object.entries(merged)) if (v) sp.set(k, v)
    router.push(`/dashboard/roster?${sp.toString()}`)
  }
  const done = (message: string) => {
    setPanel(null)
    setNotice(message)
    router.refresh()
    window.setTimeout(() => setNotice(null), 6000)
  }

  const roles = useMemo(() => [...new Set(board.members.map((m) => m.role))], [board.members])
  const members = useMemo(() => {
    const withTemplate = templateFilter
      ? new Set(board.shifts.filter((s) => s.templateId === templateFilter).map((s) => s.membershipId))
      : null
    return board.members.filter(
      (m) =>
        (!query || m.name.toLowerCase().includes(query.toLowerCase())) &&
        (!role || m.role === role) &&
        (!withTemplate || withTemplate.has(m.id)),
    )
  }, [board.members, board.shifts, query, role, templateFilter])

  const open = (state: ShiftPanelState) => setPanel({ kind: 'shift', state })
  const m = board.metrics
  const first = days[0]
  const last = days[days.length - 1]

  return (
    <div className="mt-6 space-y-5">
      {/* header */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto min-w-0">
            <p className="text-sm text-muted-foreground">
              <span className="mr-2 font-medium text-foreground">{board.branch.name}</span>
              <span aria-live="polite">{rangeLabel(first, last)}</span>
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-border p-0.5 text-sm" role="group" aria-label="View">
            {(['week', 'month', 'day'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => go({ view: v })} className={`rounded-md px-3 py-1.5 capitalize ${view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
                {v}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button className="rounded-lg border border-border p-2 hover:bg-muted" aria-label={`Previous ${view}`} onClick={() => go({ date: prev })}><ChevronLeft size={16} /></button>
            <button className={`${btn} border`} onClick={() => go({ date: today })}>Today</button>
            <button className="rounded-lg border border-border p-2 hover:bg-muted" aria-label={`Next ${view}`} onClick={() => go({ date: next })}><ChevronRight size={16} /></button>
          </div>
          <input type="date" aria-label="Go to date" className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm" value={anchor} onChange={(e) => e.target.value && go({ date: e.target.value })} />
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button className={`${btn} flex items-center gap-2 bg-primary text-primary-foreground shadow-sm`} onClick={() => open({ shift: null, membershipId: members[0]?.id ?? board.members[0]?.id ?? '', date: view === 'day' ? anchor : days.includes(today) ? today : first })} disabled={board.members.length === 0}>
              <CalendarPlus size={15} /> Add shift
            </button>
            <button className={`${btn} flex items-center gap-2 border`} onClick={() => setPanel({ kind: 'bulk' })}><Users2 size={15} /> Bulk assign</button>
            <button className={`${btn} flex items-center gap-2 border`} onClick={() => setPanel({ kind: 'templates' })}><Settings2 size={15} /> Shift settings</button>
            {exportHref && (
              <a className={`${btn} ml-auto flex items-center gap-2 border`} href={exportHref}><Download size={15} /> Export CSV</a>
            )}
          </div>
        )}
      </div>

      {notice && <p className={okBox} role="status">{notice}</p>}

      {/* summary */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <Metric icon={Users} label="Total employees" value={m.totalEmployees} />
        <Metric icon={CalendarCheck} label="Assigned shifts" value={m.assignedShifts} />
        <Metric icon={UserX} label="Unassigned employees" value={m.unassignedEmployees} />
        <Metric icon={AlertTriangle} label="Scheduling conflicts" value={m.conflicts} tone="warn" />
      </div>

      {/* filters */}
      {canEdit && view !== 'month' && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1 sm:max-w-xs">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input className={`${fieldInput} pl-9`} placeholder="Search employees" aria-label="Search employees" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <select className="rounded-lg border border-border bg-background px-3 py-2 text-sm" aria-label="Filter by designation" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All designations</option>
            {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r as MemberRole] ?? r}</option>)}
          </select>
          <select className="rounded-lg border border-border bg-background px-3 py-2 text-sm" aria-label="Filter by shift" value={templateFilter} onChange={(e) => setTemplateFilter(e.target.value)}>
            <option value="">All shifts</option>
            {board.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      )}

      {/* body */}
      {view === 'month' ? (
        <MonthOverview days={days} anchor={anchor} today={today} shifts={board.shifts} onPick={(d) => go({ view: 'day', date: d })} />
      ) : (
        <RosterGrid
          days={days}
          today={today}
          members={members}
          shifts={board.shifts}
          canEdit={canEdit}
          onAdd={(membershipId, date) => open({ shift: null, membershipId, date })}
          onEdit={(shift: BoardShift) => open({ shift, membershipId: shift.membershipId, date: shift.shiftDate })}
        />
      )}

      {/* legend */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500/40" />Morning</li>
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-sky-500/40" />Evening</li>
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-rose-500/40" />Night</li>
        <li>An empty cell is “Unassigned” — not an absence.</li>
      </ul>

      {panel?.kind === 'shift' && (
        <ShiftPanel
          key={panel.state.shift?.id ?? `${panel.state.membershipId}-${panel.state.date}`}
          state={panel.state}
          branchId={board.branch.id}
          members={board.members}
          templates={board.templates}
          today={today}
          onClose={() => setPanel(null)}
          onSaved={done}
        />
      )}
      {panel?.kind === 'templates' && <TemplatesPanel branchId={board.branch.id} templates={board.templates} onClose={() => setPanel(null)} onChanged={(msg) => { setNotice(msg); router.refresh() }} />}
      {panel?.kind === 'bulk' && <BulkDialog branchId={board.branch.id} defaultFrom={days.includes(today) ? today : first} members={board.members} templates={board.templates} onClose={() => setPanel(null)} onDone={done} />}
    </div>
  )
}
