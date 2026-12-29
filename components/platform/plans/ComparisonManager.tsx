'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowLeft, ChevronDown, Eye, EyeOff, ExternalLink, GripVertical, RotateCcw, Save, Type, Undo2 } from 'lucide-react'
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, verticalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { saveComparisonLayout } from '@/lib/actions/plan-comparison'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { cn } from '@/lib/utils/cn'
import { LIMITS_OF_LAYOUT, isLimitKey, isSummaryKey, displayName, getDisplayFeature, layoutProblem, type ComparisonLayout, type LayoutGroup, type LayoutItem } from '@/lib/platform/plans/comparison-layout'
import type { AdminComparison } from '@/lib/platform/plans/comparison'

/**
 * Super Admin: how the public pricing comparison is organised.
 *
 * Everything here is PRESENTATION. A row points at an existing entitlement key
 * (shown in grey so the real identity is always visible) and an optional display
 * label; renaming either changes only the words on the page. Which plan gets a
 * tick is never set here — it is read from each plan's real entitlements.
 *
 * Edits happen on a local copy (drag, rename, hide, move) and are saved once, in
 * one transaction, so the public page never shows a half-applied change.
 */

const input = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring'

let counter = 0
const tempId = () => `new:${++counter}`

/** Blank text is "no text", so it is not a difference. */
const textsKey = (t: Record<string, string> | undefined) =>
  JSON.stringify(Object.entries(t ?? {}).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()]).sort(([x], [y]) => x.localeCompare(y)))

const shape = (l: ComparisonLayout) => JSON.stringify(l.map((g) => [g.title, g.active, g.items.map((i) => [i.featureKey, i.label, i.active, textsKey(i.texts)])]))
const sameLayout = (a: ComparisonLayout, b: ComparisonLayout) => shape(a) === shape(b)

export function ComparisonManager({ initial }: { initial: AdminComparison }) {
  const router = useRouter()
  const confirm = useConfirm()
  const [pending, start] = useTransition()
  const [layout, setLayout] = useState<ComparisonLayout>(initial.layout)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  // Dirty against what is SAVED, so a feature the editor placed on its own still shows as unsaved.
  const dirty = !sameLayout(layout, initial.stored) || !initial.configured
  const changed = !sameLayout(layout, initial.layout)
  const problem = layout.length > 0 ? layoutProblem(layout) : null

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const patchGroup = (id: string, f: (g: LayoutGroup) => LayoutGroup) => setLayout((cur) => cur.map((g) => (g.id === id ? f(g) : g)))
  const patchItem = (gid: string, iid: string, f: (i: LayoutItem) => LayoutItem) => patchGroup(gid, (g) => ({ ...g, items: g.items.map((i) => (i.id === iid ? f(i) : i)) }))

  function dragGroups(e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    setLayout((cur) => arrayMove(cur, cur.findIndex((g) => g.id === active.id), cur.findIndex((g) => g.id === over.id)))
  }
  function dragItems(gid: string, e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    patchGroup(gid, (g) => ({ ...g, items: arrayMove(g.items, g.items.findIndex((i) => i.id === active.id), g.items.findIndex((i) => i.id === over.id)) }))
  }

  const moveItem = (from: string, item: LayoutItem, to: string) => {
    if (from === to) return
    setLayout((cur) =>
      cur.map((g) => (g.id === from ? { ...g, items: g.items.filter((i) => i.id !== item.id) } : g.id === to ? { ...g, items: [...g.items, item] } : g)),
    )
  }
  function save(next: ComparisonLayout) {
    start(async () => {
      const r = await saveComparisonLayout(
        next.map((g) => ({ title: g.title, active: g.active, items: g.items.map((i) => ({ featureKey: i.featureKey, label: i.label, active: i.active, texts: i.texts ?? {} })) })),
        initial.revision,
      )
      if (r.error) {
        toast.error(r.error)
        return
      }
      toast.success(next.length === 0 ? 'Back to the default layout' : 'Pricing comparison saved')
      router.refresh()
    })
  }

  async function resetToDefault() {
    const ok = await confirm({
      title: 'Go back to the default layout?',
      description: 'Your categories, labels and order are removed and the page uses the catalogue’s own grouping again. Plans and entitlements are not affected.',
      confirmText: 'Use default layout',
      variant: 'destructive',
    })
    if (ok) save([])
  }

  return (
    <div>
      <Link href="/admin/plans" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft size={14} aria-hidden /> Plans
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-[-0.03em]">Pricing comparison</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            The table on the home page. Group features under headings, rename them and choose the order. Display only — it changes what visitors read,
            never what a plan includes: each tick comes from the plan&apos;s own entitlements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/#pricing" target="_blank" className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted">
            <ExternalLink size={14} aria-hidden /> View page
          </Link>
          {initial.configured && (
            <button type="button" onClick={resetToDefault} disabled={pending} className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted disabled:opacity-50">
              <RotateCcw size={14} aria-hidden /> Default layout
            </button>
          )}
          {changed && (
            <button type="button" onClick={() => setLayout(initial.layout)} disabled={pending} className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors hover:bg-muted disabled:opacity-50">
              <Undo2 size={14} aria-hidden /> Discard
            </button>
          )}
          <button
            type="button"
            onClick={() => save(layout)}
            disabled={pending || !dirty || problem !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover disabled:opacity-50"
          >
            <Save size={14} aria-hidden /> {pending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>

      {!initial.configured && (
        <p className="mt-4 rounded-xl border border-dashed bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          The page is using the <span className="font-medium text-foreground">default layout</span>, grouped like the plan editor. Change anything below and save to take
          control of it; until then new features appear on the page by themselves.
        </p>
      )}
      {initial.added.length > 0 && (
        <p className="mt-4 rounded-xl border border-amber/30 bg-amber-bg px-4 py-3 text-sm text-amber">
          {initial.added.length} new feature{initial.added.length === 1 ? ' was' : 's were'} added to {initial.added.length === 1 ? 'its' : 'their'} category below
          ({initial.added.map(displayName).join(', ')}). Review, relabel or hide {initial.added.length === 1 ? 'it' : 'them'}, then save to show {initial.added.length === 1 ? 'it' : 'them'} on the page.
        </p>
      )}
      {problem && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{problem}</p>}

      <div className="mt-6">
        {/* ── categories ─────────────────────────────────────────────────── */}
        <section aria-label="Categories">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragGroups}>
            <SortableContext items={layout.map((g) => g.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-3">
                {layout.map((g) => (
                  <GroupCard
                    key={g.id}
                    group={g}
                    groups={layout}
                    open={!collapsed.has(g.id)}
                    sensors={sensors}
                    onToggleOpen={() => setCollapsed((c) => { const n = new Set(c); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n })}
                    onRename={(title) => patchGroup(g.id, (x) => ({ ...x, title }))}
                    onActive={(active) => patchGroup(g.id, (x) => ({ ...x, active }))}
                    onDragItems={(e) => dragItems(g.id, e)}
                    onLabel={(iid, label) => patchItem(g.id, iid, (i) => ({ ...i, label }))}
                    onItemActive={(iid, active) => patchItem(g.id, iid, (i) => ({ ...i, active }))}
                    plans={initial.plans}
                    onTexts={(iid, texts) => patchItem(g.id, iid, (i) => ({ ...i, texts }))}
                    onMoveItem={(item, to) => moveItem(g.id, item, to)}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>

          {layout.length === 0 && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No categories. Save to use the default layout.</p>}

        </section>

      </div>
    </div>
  )
}

function GroupCard({
  group, groups, open, sensors, onToggleOpen, onRename, onActive, onDragItems, onLabel, onItemActive, onMoveItem, plans, onTexts,
}: {
  plans: { id: string; name: string }[]
  onTexts: (itemId: string, texts: Record<string, string>) => void
  group: LayoutGroup
  groups: ComparisonLayout
  open: boolean
  sensors: ReturnType<typeof useSensors>
  onToggleOpen: () => void
  onRename: (title: string) => void
  onActive: (active: boolean) => void
  onDragItems: (e: DragEndEvent) => void
  onLabel: (itemId: string, label: string | null) => void
  onItemActive: (itemId: string, active: boolean) => void
  onMoveItem: (item: LayoutItem, to: string) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: group.id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('rounded-2xl border bg-card shadow-sm', isDragging && 'z-10 opacity-70 shadow-lg', !group.active && 'bg-muted/30')}
    >
      <div className="flex items-center gap-2 p-3">
        <button ref={setActivatorNodeRef} type="button" aria-label={`Drag to reorder ${group.title || 'category'}`} className="cursor-grab touch-none rounded-md p-1.5 text-muted-foreground hover:bg-muted active:cursor-grabbing" {...attributes} {...listeners}>
          <GripVertical size={16} aria-hidden />
        </button>
        <button type="button" onClick={onToggleOpen} aria-expanded={open} aria-label={open ? 'Collapse category' : 'Expand category'} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted">
          <ChevronDown size={16} aria-hidden className={cn('transition-transform', !open && '-rotate-90')} />
        </button>
        <input className={cn(input, 'min-w-0 flex-1 font-semibold')} maxLength={LIMITS_OF_LAYOUT.titleMax} value={group.title} onChange={(e) => onRename(e.target.value)} aria-label="Category name" placeholder="Category name" />
        <span className="hidden shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground sm:inline">{group.items.length}</span>
        <button type="button" onClick={() => onActive(!group.active)} aria-pressed={group.active} title={group.active ? 'Visible on the page — click to hide' : 'Hidden — click to show'} className={cn('rounded-md p-1.5 transition-colors hover:bg-muted', group.active ? 'text-primary' : 'text-muted-foreground')}>
          {group.active ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
          <span className="sr-only">{group.active ? 'Hide category' : 'Show category'}</span>
        </button>
      </div>

      {open && (
        <div className="border-t px-3 pb-3 pt-2">
          {group.items.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">No features here. Use “Move to…” on a feature in another category to put it here.</p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragItems}>
              <SortableContext items={group.items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                <ul className="space-y-1.5">
                  {group.items.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      others={groups.filter((g) => g.id !== group.id)}
                      onLabel={(l) => onLabel(item.id, l)}
                      onActive={(a) => onItemActive(item.id, a)}
                      onMove={(to) => onMoveItem(item, to)}
                      plans={plans}
                      onTexts={(t) => onTexts(item.id, t)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
        </div>
      )}
    </li>
  )
}

function ItemRow({
  item, others, onLabel, onActive, onMove, plans, onTexts,
}: {
  plans: { id: string; name: string }[]
  onTexts: (texts: Record<string, string>) => void
  item: LayoutItem
  others: ComparisonLayout
  onLabel: (label: string | null) => void
  onActive: (active: boolean) => void
  onMove: (to: string) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  const name = displayName(item.featureKey)
  const known = !!getDisplayFeature(item.featureKey)
  const [textsOpen, setTextsOpen] = useState(false)
  // A limit shows a number per plan, so there is no tick to replace with words.
  const canText = plans.length > 0 && !isLimitKey(item.featureKey)
  const setCount = Object.values(item.texts ?? {}).filter((t) => t.trim() !== '').length
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('flex flex-wrap items-center gap-2 rounded-xl border bg-background p-2', isDragging && 'z-10 opacity-70 shadow-md', !item.active && 'opacity-60')}
    >
      <button ref={setActivatorNodeRef} type="button" aria-label={`Drag to reorder ${name}`} className="cursor-grab touch-none rounded-md p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing" {...attributes} {...listeners}>
        <GripVertical size={14} aria-hidden />
      </button>
      <div className="min-w-[9rem] flex-1">
        <input
          className={cn(input, 'py-1.5')}
          maxLength={LIMITS_OF_LAYOUT.labelMax}
          value={item.label ?? ''}
          onChange={(e) => onLabel(e.target.value === '' ? null : e.target.value)}
          placeholder={name}
          aria-label={`Display label for ${name}`}
        />
        <p className="mt-0.5 truncate px-1 text-[11px] text-muted-foreground" title="The plan feature this row shows. It cannot be changed here; only the words on the page can.">
          {isLimitKey(item.featureKey) ? 'Usage limit' : 'Feature'}: {name}{!known && ' · no longer in the plan system'}
        </p>
      </div>
      {others.length > 0 && (
        <select aria-label={`Move ${name} to another category`} className="max-w-[9rem] rounded-lg border bg-background px-2 py-1.5 text-xs" value="" onChange={(e) => e.target.value && onMove(e.target.value)}>
          <option value="">Move to…</option>
          {others.map((g) => <option key={g.id} value={g.id}>{g.title || 'Untitled'}</option>)}
        </select>
      )}
      {canText && (
        <button
          type="button"
          onClick={() => setTextsOpen((o) => !o)}
          aria-expanded={textsOpen}
          title="Show your own words instead of a tick for a plan"
          className={cn('inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors hover:bg-muted', setCount > 0 ? 'text-primary' : 'text-muted-foreground')}
        >
          <Type size={14} aria-hidden /> Text{setCount > 0 && <span className="rounded-full bg-primary/10 px-1.5 tabular-nums">{setCount}</span>}
        </button>
      )}
      <button type="button" onClick={() => onActive(!item.active)} aria-pressed={item.active} title={item.active ? 'Shown — click to hide' : 'Hidden — click to show'} className={cn('rounded-md p-1.5 hover:bg-muted', item.active ? 'text-primary' : 'text-muted-foreground')}>
        {item.active ? <Eye size={15} aria-hidden /> : <EyeOff size={15} aria-hidden />}
        <span className="sr-only">{item.active ? 'Hide feature' : 'Show feature'}</span>
      </button>
      {canText && textsOpen && (
        <div className="basis-full rounded-lg bg-muted/40 p-3">
          {/* This feature's own description, so the text is about what THIS row is. */}
          <p className="text-xs font-semibold text-foreground">{name}</p>
          {getDisplayFeature(item.featureKey)?.description && (
            <p className="mt-0.5 text-xs text-muted-foreground">{getDisplayFeature(item.featureKey)!.description}</p>
          )}
          <p className="mt-1.5 text-xs text-muted-foreground">
            {isSummaryKey(item.featureKey)
              ? 'Type what each plan should read here instead of the automatic wording. Blank keeps it.'
              : 'Type what each plan gets from this feature, in place of the tick. Only plans that include it show the words; the others still show “not included”. Blank keeps the tick.'}
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => (
              <label key={p.id} className="block">
                <span className="text-[11px] font-medium text-muted-foreground">{p.name}</span>
                <input
                  className={cn(input, 'mt-0.5 py-1.5')}
                  maxLength={LIMITS_OF_LAYOUT.textMax}
                  value={item.texts?.[p.id] ?? ''}
                  placeholder={isSummaryKey(item.featureKey) ? 'Automatic' : 'Tick'}
                  onChange={(e) => onTexts({ ...(item.texts ?? {}), [p.id]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </li>
  )
}
