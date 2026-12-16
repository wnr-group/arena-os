'use client'

import { useState, useTransition } from 'react'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { btn } from '@/lib/ui/button'
import { countTemplateFutureShifts, saveShiftTemplate, setShiftTemplateActive } from '@/lib/actions/roster'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import type { BoardTemplate } from '@/lib/roster/data'
import { inferShiftType, isOvernight, validateShiftTimes } from '@/lib/roster/rules'
import { Drawer } from './Drawer'
import { CATEGORY_LABEL, CATEGORY_STYLE, durationLabel, errorBox, fieldInput, fieldLabel } from './roster-ui'
import { formatTime12 } from '@/lib/roster/rules'

type Draft = {
  id?: string
  name: string
  type: BoardTemplate['type']
  starts: string
  ends: string
  breakMinutes: number
  breakPaid: boolean
  description: string
}
const blank: Draft = { name: '', type: 'morning', starts: '09:00', ends: '17:00', breakMinutes: 0, breakPaid: false, description: '' }

export function TemplatesPanel({
  branchId,
  templates,
  onClose,
  onChanged,
}: {
  branchId: string
  templates: BoardTemplate[]
  onClose: () => void
  onChanged: (message: string) => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const confirm = useConfirm()
  const timeError = draft ? validateShiftTimes(draft.starts, draft.ends) : null

  function edit(t: BoardTemplate) {
    setError(null)
    setDraft({ id: t.id, name: t.name, type: t.type, starts: t.starts, ends: t.ends, breakMinutes: t.breakMinutes, breakPaid: t.breakPaid, description: t.description ?? '' })
  }

  function save() {
    if (!draft) return
    if (!draft.name.trim()) return setError('Give the shift a name.')
    if (timeError) return setError(timeError)
    setError(null)
    start(async () => {
      // Editing a shift also updates the future shifts generated from it (never
      // past or hand-edited ones): say how many before doing it.
      const original = draft.id ? templates.find((t) => t.id === draft.id) : null
      const changed =
        !!original &&
        (original.name !== draft.name.trim() || original.starts !== draft.starts || original.ends !== draft.ends || original.type !== draft.type)
      if (changed) {
        const c = await countTemplateFutureShifts({ id: draft.id! })
        if (c.error) return setError(c.error)
        if ((c.count ?? 0) > 0) {
          const ok = await confirm({
            title: 'Update upcoming shifts?',
            description: `This will also update ${c.count} upcoming shift${c.count === 1 ? '' : 's'} generated from this one. Past shifts and shifts you edited by hand are not changed.`,
            confirmText: 'Save and update',
            variant: 'default',
          })
          if (!ok) return
        }
      }
      const r = await saveShiftTemplate({
        id: draft.id,
        branchId: null,
        name: draft.name,
        type: draft.type,
        starts: draft.starts,
        ends: draft.ends,
        breakMinutes: 0,
        breakPaid: false,
        description: draft.description || null,
        color: null,
      })
      if (r.error) return setError(r.error)
      setDraft(null)
      const left = r.sync?.skipped.length ?? 0
      onChanged(
        !draft.id
          ? 'Shift created.'
          : r.sync && r.sync.updated > 0
            ? `Shift updated, and ${r.sync.updated} upcoming shift${r.sync.updated === 1 ? '' : 's'} changed to match.${left ? ` ${left} could not be changed because they would overlap another shift.` : ''}`
            : left
              ? `Shift updated. ${left} upcoming shift${left === 1 ? '' : 's'} could not be changed because they would overlap another shift.`
              : 'Shift updated. Past and hand-edited shifts keep their original times.',
      )
    })
  }

  function toggle(t: BoardTemplate) {
    start(async () => {
      const r = await setShiftTemplateActive({ id: t.id, isActive: !t.isActive })
      if (r.error) setError(r.error)
      else onChanged(t.isActive ? `“${t.name}” deactivated.` : `“${t.name}” activated.`)
    })
  }

  return (
    <Drawer title="Shift settings" subtitle="Reusable shifts for this branch" onClose={onClose} wide>
      <div className="space-y-4">
        {error && <p className={errorBox} role="alert">{error}</p>}

        {!draft && (
          <button className={`${btn} flex items-center gap-2 border`} onClick={() => { setError(null); setDraft(blank) }}>
            <Plus size={15} /> New shift
          </button>
        )}

        {draft && (
          <div className="space-y-3 rounded-xl border border-border p-4">
            <h3 className="text-sm font-semibold">{draft.id ? 'Edit shift' : 'New shift'}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel} htmlFor="tp-name">Name</label>
                <input id="tp-name" className={fieldInput} value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div>
                <label className={fieldLabel} htmlFor="tp-type">Colour</label>
                <select id="tp-type" className={fieldInput} value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as Draft['type'] })}>
                  {Object.entries(CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className={fieldLabel} htmlFor="tp-start">Starts</label>
                <input id="tp-start" type="time" className={fieldInput} value={draft.starts} onChange={(e) => setDraft({ ...draft, starts: e.target.value, type: draft.id ? draft.type : inferShiftType(e.target.value) })} />
              </div>
              <div>
                <label className={fieldLabel} htmlFor="tp-end">Ends</label>
                <input id="tp-end" type="time" className={fieldInput} value={draft.ends} onChange={(e) => setDraft({ ...draft, ends: e.target.value })} />
              </div>
            </div>
            {!timeError && <p className="text-xs text-muted-foreground">{durationLabel(draft.starts, draft.ends)}{isOvernight(draft.starts, draft.ends) ? ' · overnight (ends the next day)' : ''}</p>}
            {timeError && <p className="text-sm text-destructive">{timeError}</p>}
            <div>
              <label className={fieldLabel} htmlFor="tp-desc">Description (optional)</label>
              <input id="tp-desc" className={fieldInput} value={draft.description} maxLength={300} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </div>
            <div className="flex gap-2">
              <button className={`${btn} flex items-center gap-2 bg-primary text-primary-foreground`} onClick={save} disabled={pending}>
                {pending && <Loader2 size={15} className="animate-spin" />} Save
              </button>
              <button className={`${btn} border`} onClick={() => { setDraft(null); setError(null) }} disabled={pending}>Cancel</button>
            </div>
          </div>
        )}

        {templates.length === 0 && !draft && <p className="py-6 text-center text-sm text-muted-foreground">No shifts yet. Create one to start scheduling.</p>}
        <ul className="space-y-2">
          {templates.map((t) => (
            <li key={t.id} className={`flex items-center gap-3 rounded-xl border p-3 ${t.isActive ? 'border-border' : 'border-dashed border-border opacity-70'}`}>
              <span className={`rounded-md border px-2 py-1 text-xs font-medium ${CATEGORY_STYLE[t.type]}`}>{CATEGORY_LABEL[t.type]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t.name}{!t.isActive && <span className="ml-2 text-xs text-muted-foreground">Inactive</span>}</p>
                <p className="text-xs text-muted-foreground">
                  {formatTime12(t.starts)} – {formatTime12(t.ends)}
                </p>
              </div>
              <button className="rounded-md p-2 text-muted-foreground hover:bg-muted" aria-label={`Edit ${t.name}`} onClick={() => edit(t)}><Pencil size={15} /></button>
              <button className={`${btn} border text-xs`} onClick={() => toggle(t)} disabled={pending}>{t.isActive ? 'Deactivate' : 'Activate'}</button>
            </li>
          ))}
        </ul>
      </div>
    </Drawer>
  )
}
