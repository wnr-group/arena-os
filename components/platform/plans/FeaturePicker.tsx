'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronDown, Lock, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { FEATURE_MODULES, FEATURES, type FeatureDef } from '@/lib/platform/features/registry'

/**
 * The searchable, grouped feature catalogue used by the plan editor and the
 * universal-features page. It owns only the browsing state (search, module
 * filter, which sections are open); what each row MEANS — ticked, locked, why —
 * is decided by the parent through `rowState`, so the same picker serves both
 * screens and neither re-implements the inheritance rule.
 */

export type RowState = {
  checked: boolean
  /** Cannot be toggled here (already included for another reason). */
  locked: boolean
  /** Why it is locked / where it comes from, in words. */
  note?: string
  /** Visual treatment: introduced here vs. arriving from elsewhere. */
  tone?: 'own' | 'inherited' | 'universal'
}

export function FeaturePicker({
  rowState,
  onToggle,
  onSetMany,
  onClear,
  selectedLabel,
  clearLabel = 'Clear selection',
  emptyHint,
}: {
  rowState: (f: FeatureDef) => RowState
  onToggle: (f: FeatureDef) => void
  /** Select-all / deselect-all for the given (unlocked) features. */
  onSetMany: (features: FeatureDef[], on: boolean) => void
  onClear: () => void
  selectedLabel: React.ReactNode
  clearLabel?: string
  emptyHint?: string
}) {
  const [query, setQuery] = useState('')
  const [moduleFilter, setModuleFilter] = useState<string>('all')
  const [closed, setClosed] = useState<Set<string>>(new Set())

  const q = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      FEATURE_MODULES.filter((m) => moduleFilter === 'all' || m.id === moduleFilter)
        .map((module) => ({
          module,
          features: FEATURES.filter(
            (f) =>
              f.module === module.id &&
              (q === '' || f.label.toLowerCase().includes(q) || f.description.toLowerCase().includes(q)),
          ),
        }))
        .filter((g) => g.features.length > 0),
    [q, moduleFilter],
  )

  const toggleOpen = (id: string) =>
    setClosed((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search features"
            aria-label="Search features"
            className="w-full rounded-lg border bg-background py-2 pl-9 pr-3 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring"
          />
        </div>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          aria-label="Filter by module"
          className="rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="all">All modules</option>
          {FEATURE_MODULES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground" aria-live="polite">
          {selectedLabel}
        </p>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X size={12} aria-hidden /> {clearLabel}
        </button>
      </div>

      {groups.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed px-4 py-10 text-center">
          <p className="text-sm font-medium">No features match “{query}”</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {emptyHint ?? 'Try a different word, or show all modules.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setModuleFilter('all')
            }}
            className="mt-3 text-xs font-semibold text-primary hover:underline"
          >
            Reset search
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {groups.map(({ module, features }) => {
            const states = features.map((f) => ({ f, s: rowState(f) }))
            const editable = states.filter((x) => !x.s.locked)
            const checkedCount = states.filter((x) => x.s.checked).length
            const allEditableOn = editable.length > 0 && editable.every((x) => x.s.checked)
            // While searching, every matching section is open: a hit inside a
            // collapsed section would otherwise look like no result at all.
            const open = q !== '' || !closed.has(module.id)
            return (
              <section key={module.id} className="overflow-hidden rounded-xl border bg-card">
                <header className="flex items-center gap-2 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleOpen(module.id)}
                    aria-expanded={open}
                    aria-controls={`mod-${module.id}`}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <ChevronDown
                      size={16}
                      aria-hidden
                      className={cn('shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{module.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">{module.description}</span>
                    </span>
                  </button>
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                    {checkedCount} of {features.length}
                  </span>
                  {editable.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSetMany(editable.map((x) => x.f), !allEditableOn)}
                      className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                    >
                      {allEditableOn ? 'Deselect all' : 'Select all'}
                    </button>
                  )}
                </header>

                {open && (
                  <ul id={`mod-${module.id}`} className="divide-y border-t">
                    {states.map(({ f, s }) => (
                      <li key={f.key}>
                        <label
                          className={cn(
                            'flex items-start gap-3 px-4 py-3 text-sm',
                            s.locked ? 'cursor-default bg-muted/30' : 'cursor-pointer hover:bg-muted/40',
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={s.checked}
                            disabled={s.locked}
                            onChange={() => onToggle(f)}
                            className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className={cn('font-medium', s.locked && 'text-foreground/80')}>{f.label}</span>
                              {s.note && (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                                    s.tone === 'universal'
                                      ? 'bg-sky-50 text-sky-700'
                                      : 'bg-muted text-muted-foreground',
                                  )}
                                >
                                  {s.locked ? <Lock size={10} aria-hidden /> : <Check size={10} aria-hidden />}
                                  {s.note}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{f.description}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
