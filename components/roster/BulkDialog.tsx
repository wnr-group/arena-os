'use client'

import { formatTime12 } from '@/lib/format'
import { useMemo, useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { btn } from '@/lib/ui/button'
import { applyBulkAssign, previewBulkAssign } from '@/lib/actions/roster'
import type { BoardMember, BoardTemplate } from '@/lib/roster/data'
import type { BatchSummary } from '@/lib/roster/service'
import { validateDateRange } from '@/lib/roster/rules'
import { Drawer } from './Drawer'
import { WEEKDAYS, errorBox, fieldInput, fieldLabel, okBox } from './roster-ui'

type Preview = BatchSummary & { total: number }

/** Assign one shift (or Weekly Off) to many employees over a date range; preview first, then confirm. */
export function BulkDialog({
  branchId,
  defaultFrom,
  members,
  templates,
  onClose,
  onDone,
}: {
  branchId: string
  defaultFrom: string
  members: BoardMember[]
  templates: BoardTemplate[]
  onClose: () => void
  onDone: (message: string) => void
}) {
  const active = templates.filter((t) => t.isActive)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [from, setFrom] = useState(defaultFrom)
  const [to, setTo] = useState(defaultFrom)
  const [weekdays, setWeekdays] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]))
  const [templateId, setTemplateId] = useState<string>(active[0]?.id ?? '')
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const shown = useMemo(() => members.filter((m) => m.name.toLowerCase().includes(search.toLowerCase())), [members, search])
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? 'Employee'
  const input = () => ({ branchId, membershipIds: [...selected], from, to, weekdays: [...weekdays], templateId })
  const invalidate = () => setPreview(null)
  const flip = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set)
    if (n.has(v)) n.delete(v)
    else n.add(v)
    return n
  }

  function validate(): string | null {
    if (selected.size === 0) return 'Select at least one employee.'
    const range = validateDateRange(from, to)
    if (range) return range
    if (weekdays.size === 0) return 'Choose at least one weekday.'
    if (!templateId) return 'Choose a shift.'
    return null
  }

  function runPreview() {
    const v = validate()
    if (v) return setError(v)
    setError(null)
    start(async () => {
      const r = await previewBulkAssign(input())
      if (r.error) setError(r.error)
      else setPreview(r.summary ?? null)
    })
  }
  function apply() {
    setError(null)
    start(async () => {
      const r = await applyBulkAssign(input())
      if (r.error) return setError(r.error)
      const s = r.summary!
      onDone(`${s.created} shift${s.created === 1 ? '' : 's'} assigned${s.skipped + s.conflicts ? `, ${s.skipped + s.conflicts} skipped` : ''}.`)
    })
  }

  return (
    <Drawer
      title="Bulk assign"
      subtitle="Assign a shift to several employees at once"
      onClose={onClose}
      wide
      footer={
        <div className="flex gap-2">
          {preview ? (
            <button className={`${btn} flex items-center gap-2 bg-primary text-primary-foreground`} onClick={apply} disabled={pending || preview.created === 0}>
              {pending && <Loader2 size={15} className="animate-spin" />} Confirm — create {preview.created}
            </button>
          ) : (
            <button className={`${btn} flex items-center gap-2 bg-primary text-primary-foreground`} onClick={runPreview} disabled={pending}>
              {pending && <Loader2 size={15} className="animate-spin" />} Preview
            </button>
          )}
          <button className={`${btn} border`} onClick={onClose} disabled={pending}>Cancel</button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <p className={errorBox} role="alert">{error}</p>}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className={fieldLabel}>Employees ({selected.size} selected)</span>
            <button type="button" className="text-xs text-primary" onClick={() => { invalidate(); setSelected(selected.size === shown.length ? new Set() : new Set(shown.map((m) => m.id))) }}>
              {selected.size === shown.length && shown.length > 0 ? 'Clear' : 'Select all'}
            </button>
          </div>
          <input className={`${fieldInput} mb-2`} placeholder="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search employees" />
          <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {shown.map((m) => (
              <li key={m.id}>
                <label className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input type="checkbox" checked={selected.has(m.id)} onChange={() => { invalidate(); setSelected(flip(selected, m.id)) }} /> {m.name}
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel} htmlFor="bk-from">From</label>
            <input id="bk-from" type="date" className={fieldInput} value={from} onChange={(e) => { invalidate(); setFrom(e.target.value) }} />
          </div>
          <div>
            <label className={fieldLabel} htmlFor="bk-to">To</label>
            <input id="bk-to" type="date" className={fieldInput} value={to} onChange={(e) => { invalidate(); setTo(e.target.value) }} />
          </div>
        </div>

        <div>
          <span className={fieldLabel}>Days of the week</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days of the week">
            {WEEKDAYS.map((d) => (
              <button key={d.n} type="button" aria-pressed={weekdays.has(d.n)} onClick={() => { invalidate(); setWeekdays(flip(weekdays, d.n)) }} className={`rounded-full border px-3 py-1 text-sm ${weekdays.has(d.n) ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>
                {d.short}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className={fieldLabel} htmlFor="bk-shift">Shift</label>
          <select id="bk-shift" className={fieldInput} value={templateId} onChange={(e) => { invalidate(); setTemplateId(e.target.value) }}>
            {active.map((t) => <option key={t.id} value={t.id}>{t.name} ({formatTime12(t.starts)}–{formatTime12(t.ends)})</option>)}
          </select>
        </div>

        {preview && (
          <div className="space-y-2" aria-live="polite">
            <p className={okBox}>
              {preview.created} of {preview.total} will be created
              {preview.skipped + preview.conflicts > 0 ? `; ${preview.skipped + preview.conflicts} will be skipped.` : '.'}
            </p>
            {preview.details.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-y-auto text-sm text-muted-foreground">
                {preview.details.map((d, i) => <li key={i}>{nameOf(d.membershipId)} · {d.date} — {d.message}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
