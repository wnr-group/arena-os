'use client'

import { formatTime12 } from '@/lib/format'
import { TimeInput } from '@/components/ui/TimeInput'
import { useMemo, useState, useTransition } from 'react'
import { History, Loader2 } from 'lucide-react'
import { btn } from '@/lib/ui/button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { cancelShift, getShiftHistory, removeShift, saveShift } from '@/lib/actions/roster'
import type { BoardMember, BoardShift, BoardTemplate } from '@/lib/roster/data'
import type { HistoryEntry } from '@/lib/roster/data'
import { inferShiftType, isOvernight, validateShiftTimes } from '@/lib/roster/rules'
import { ROLE_LABELS, type MemberRole } from '@/lib/auth/roles'
import { Drawer } from './Drawer'
import { CATEGORY_LABEL, dateParts, durationLabel, errorBox, fieldInput, fieldLabel } from './roster-ui'

export type ShiftPanelState = { shift: BoardShift | null; membershipId: string; date: string }

/**
 * Add / edit one shift. Validation here mirrors lib/roster/rules.ts (the same
 * functions) so messages appear instantly; the server re-checks everything and
 * is the authority — including whether a warning can be overridden.
 */
export function ShiftPanel({
  state,
  branchId,
  members,
  templates,
  today,
  onClose,
  onSaved,
}: {
  state: ShiftPanelState
  branchId: string
  members: BoardMember[]
  templates: BoardTemplate[]
  today: string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const confirm = useConfirm()
  const editing = state.shift
  const [pending, start] = useTransition()
  const usable = templates.filter((t) => t.isActive || t.id === editing?.templateId)

  const [membershipId, setMembershipId] = useState(state.membershipId)
  const [date, setDate] = useState(state.date)
  const kind = 'work' as const
  const [templateId, setTemplateId] = useState(editing?.templateId ?? '')
  const [starts, setStarts] = useState(editing?.starts ?? '')
  const [ends, setEnds] = useState(editing?.ends ?? '')
  const [note, setNote] = useState(editing?.note ?? '')
  const [override, setOverride] = useState('')
  const [repeat, setRepeat] = useState(false)
  const [needsOverride, setNeedsOverride] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [history, setHistory] = useState<HistoryEntry[] | null>(null)

  // Repeating applies only to a NEW shift that is exactly a template's times.
  const picked = templates.find((x) => x.id === templateId)
  const canRepeat = !editing && kind === 'work' && !!picked && starts === picked.starts && ends === picked.ends
  const locked = !!editing && (editing.shiftDate < today || editing.status === 'cancelled')
  const timeError = useMemo(() => (kind === 'work' && starts && ends ? validateShiftTimes(starts, ends) : null), [kind, starts, ends])
  const fieldErrors = {
    member: membershipId ? null : 'Select an employee.',
    date: date ? null : 'Choose a date.',
    times: kind === 'work' ? (!starts || !ends ? 'Choose a shift or enter start and end times.' : timeError) : null,
  }
  const invalid = Object.values(fieldErrors).some(Boolean)

  function pickTemplate(id: string) {
    setTemplateId(id)
    const t = templates.find((x) => x.id === id)
    if (t) {
      setStarts(t.starts)
      setEnds(t.ends)
    }
  }

  function submit() {
    setSubmitted(true)
    if (invalid) return
    setError(null)
    start(async () => {
      const t = templates.find((x) => x.id === templateId)
      const r = await saveShift({
        id: editing?.id,
        membershipId,
        branchId,
        date,
        kind,
        templateId: kind === 'work' ? templateId || null : null,
        starts: kind === 'work' ? starts : null,
        ends: kind === 'work' ? ends : null,
        type: kind === 'work' ? (t?.type ?? inferShiftType(starts)) : null,
        shiftName: kind === 'work' && !templateId ? 'Custom shift' : null,
        breakMinutes: 0,
        breakPaid: false,
        note: note || null,
        overrideReason: needsOverride ? override : null,
        // One request, one transaction: the shift and its repeat are saved together or not at all.
        repeatDaily: canRepeat && repeat ? true : undefined,
      })
      if (r.needsOverride) {
        setNeedsOverride(true)
        setError(r.error ?? 'This needs a reason to continue.')
        return
      }
      if (r.error) return setError(r.error)
      onSaved(editing ? 'Shift updated.' : 'Shift added.')
    })
  }

  async function handleRemove() {
    if (!editing) return
    await confirm({
      title: 'Remove this shift?',
      description: editing.recurringScheduleId ? 'It came from a recurring schedule, so it will be marked cancelled and will not be regenerated.' : 'This cannot be undone.',
      confirmText: 'Remove',
      onConfirm: async () => {
        const r = await removeShift({ id: editing.id })
        if (r.error) setError(r.error)
        else onSaved('Shift removed.')
      },
    })
  }

  async function handleCancelShift() {
    if (!editing) return
    await confirm({
      title: 'Cancel this shift?',
      description: 'It stays on the roster, marked as cancelled.',
      confirmText: 'Cancel shift',
      onConfirm: async () => {
        const r = await cancelShift({ id: editing.id })
        if (r.error) setError(r.error)
        else onSaved('Shift cancelled.')
      },
    })
  }

  async function loadHistory() {
    if (!editing) return
    const r = await getShiftHistory(editing.id)
    if (r.error) setError(r.error)
    else setHistory(r.entries ?? [])
  }

  const p = dateParts(date || state.date)
  return (
    <Drawer
      title={editing ? 'Edit shift' : 'Add shift'}
      subtitle={`${p.weekday}, ${p.month} ${p.day}`}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <button className={`${btn} flex items-center gap-2 bg-primary text-primary-foreground shadow-sm`} disabled={pending || locked} onClick={submit}>
            {pending && <Loader2 size={15} className="animate-spin" />}
            {needsOverride ? 'Save with reason' : 'Save shift'}
          </button>
          <button className={`${btn} border`} onClick={onClose} disabled={pending}>
            Cancel
          </button>
          {editing && !locked && (
            <>
              <button className={`${btn} ml-auto border`} onClick={handleCancelShift} disabled={pending}>
                Cancel shift
              </button>
              <button className={`${btn} border border-destructive/40 text-destructive`} onClick={handleRemove} disabled={pending}>
                Delete
              </button>
            </>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {error && <p className={errorBox} role="alert">{error}</p>}
        {locked && (
          <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
            {editing?.status === 'cancelled' ? 'This shift was cancelled.' : 'Past shifts are locked and cannot be changed.'}
          </p>
        )}

        <div>
          <label className={fieldLabel} htmlFor="sp-member">Employee</label>
          <select id="sp-member" className={fieldInput} value={membershipId} onChange={(e) => setMembershipId(e.target.value)} disabled={locked}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {ROLE_LABELS[m.role as MemberRole] ?? m.role}
              </option>
            ))}
          </select>
          {submitted && fieldErrors.member && <p className="mt-1 text-sm text-destructive">{fieldErrors.member}</p>}
        </div>

        <div>
          <label className={fieldLabel} htmlFor="sp-date">Date</label>
          <input id="sp-date" type="date" className={fieldInput} value={date} onChange={(e) => setDate(e.target.value)} disabled={locked} />
          {submitted && fieldErrors.date && <p className="mt-1 text-sm text-destructive">{fieldErrors.date}</p>}
        </div>

        {kind === 'work' && (
          <>
            <div>
              <label className={fieldLabel} htmlFor="sp-template">Shift</label>
              <select id="sp-template" className={fieldInput} value={templateId} onChange={(e) => pickTemplate(e.target.value)} disabled={locked}>
                <option value="">Custom times…</option>
                {usable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({formatTime12(t.starts)}–{formatTime12(t.ends)}){t.isActive ? '' : ' · inactive'}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabel} htmlFor="sp-start">Starts</label>
                <TimeInput id="sp-start" className={fieldInput} value={starts} onChange={setStarts} disabled={locked} />
              </div>
              <div>
                <label className={fieldLabel} htmlFor="sp-end">Ends</label>
                <TimeInput id="sp-end" className={fieldInput} value={ends} onChange={setEnds} disabled={locked} />
              </div>
            </div>
            {starts && ends && !timeError && (
              <p className="text-xs text-muted-foreground">
                {durationLabel(starts, ends)}
                {isOvernight(starts, ends) ? ' · ends the next day' : ''}
                {starts && ends ? ` · ${CATEGORY_LABEL[inferShiftType(starts)].toLowerCase()} shift` : ''}
              </p>
            )}
            {(submitted || timeError) && fieldErrors.times && <p className="text-sm text-destructive">{fieldErrors.times}</p>}
          </>
        )}

        {canRepeat && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={repeat}
              onChange={(e) => setRepeat(e.target.checked)}
              disabled={locked}
            />
            <span>
              Repeat this shift every day from this date
              <span className="block text-xs text-muted-foreground">
                Weekly offs already set for this employee are kept. Leave unticked to add just this one day.
              </span>
            </span>
          </label>
        )}

        <div>
          <label className={fieldLabel} htmlFor="sp-note">Notes (optional)</label>
          <textarea id="sp-note" rows={2} maxLength={500} className={fieldInput} value={note} onChange={(e) => setNote(e.target.value)} disabled={locked} />
        </div>

        {needsOverride && (
          <div>
            <label className={fieldLabel} htmlFor="sp-override">Reason for overriding the warning</label>
            <input id="sp-override" className={fieldInput} value={override} onChange={(e) => setOverride(e.target.value)} placeholder="e.g. Covering a split shift" />
            <p className="mt-1 text-xs text-muted-foreground">This is saved with the shift and in its history.</p>
          </div>
        )}

        {editing && (
          <div className="border-t border-border pt-3">
            {history === null ? (
              <button type="button" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={loadHistory}>
                <History size={14} /> Show history
              </button>
            ) : history.length === 0 ? (
              <p className="text-sm text-muted-foreground">No history yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="font-medium capitalize">{h.action.replace(/_/g, ' ')}</span>
                    <span className="text-muted-foreground"> · {h.actor ?? 'System'} · {new Date(h.createdAt).toLocaleString()}</span>
                    {h.reason && <span className="block text-muted-foreground">“{h.reason}”</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
