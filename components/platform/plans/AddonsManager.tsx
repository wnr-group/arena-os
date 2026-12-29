'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowDown, ArrowLeft, ArrowUp, Check, Pencil, Plus, Power, Puzzle, Trash2, X } from 'lucide-react'
import { deleteAddon, reorderAddons, saveAddon, setAddonActive } from '@/lib/actions/plan-addons'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/platform/ui/primitives'
import { AddOnsSection } from '@/components/marketing/sections/AddOnsSection'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils/cn'
import type { AdminAddon } from '@/lib/platform/plans/addons'

/**
 * Super Admin: the "Optional Modular Add-Ons" packs under the public pricing
 * cards. Display only — a pack here changes the marketing page, not what any
 * business can use. The preview at the bottom is the real public component.
 */

type PlanChoice = { id: string; name: string; active: boolean }

type Draft = {
  id?: string
  name: string
  description: string
  monthlyPrice: string
  active: boolean
  includedPlanIds: string[]
}

const BLANK: Draft = { name: '', description: '', monthlyPrice: '', active: true, includedPlanIds: [] }

const input = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring'
const label = 'text-xs font-medium text-muted-foreground'

export function AddonsManager({ addons, plans }: { addons: AdminAddon[]; plans: PlanChoice[] }) {
  const router = useRouter()
  const confirm = useConfirm()
  const [pending, start] = useTransition()
  const [draft, setDraft] = useState<Draft | null>(null)

  function run(fn: () => Promise<{ error?: string }>, success?: string, after?: () => void) {
    start(async () => {
      const r = await fn()
      if (r.error) {
        toast.error(r.error)
        return
      }
      if (success) toast.success(success)
      after?.()
      router.refresh()
    })
  }

  const move = (id: string, dir: -1 | 1) => {
    const order = addons.map((a) => a.id)
    const i = order.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    run(() => reorderAddons(order))
  }

  const remove = (a: AdminAddon) =>
    run(async () => {
      const ok = await confirm({
        title: `Delete ${a.name}?`,
        description: 'It disappears from the pricing page. To hide it for now and keep it, use Hide instead.',
        confirmText: 'Delete add-on',
        variant: 'destructive',
      })
      return ok ? deleteAddon(a.id) : {}
    }, 'Add-on deleted')

  const save = () => {
    if (!draft) return
    run(
      () =>
        saveAddon({
          id: draft.id,
          name: draft.name,
          description: draft.description || null,
          monthlyPrice: draft.monthlyPrice,
          active: draft.active,
          includedPlanIds: draft.includedPlanIds,
        }),
      'Add-on saved',
      () => setDraft(null),
    )
  }

  const planName = (id: string) => plans.find((p) => p.id === id)?.name ?? 'Unknown plan'

  return (
    <div>
      <Link href="/admin/plans" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft size={13} aria-hidden /> Plans
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-[-0.03em]">Add-on packs</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            The &ldquo;Optional Modular Add-Ons&rdquo; table under the pricing cards on the home page. Display only — it changes what
            visitors read, not what a business can use.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDraft({ ...BLANK })}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover"
        >
          <Plus size={15} aria-hidden /> New add-on
        </button>
      </div>

      {draft && (
        <section className="mt-6 rounded-2xl border bg-card p-5 shadow-sm" aria-label={draft.id ? 'Edit add-on' : 'New add-on'}>
          <h2 className="text-sm font-bold">{draft.id ? 'Edit add-on' : 'New add-on'}</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_10rem]">
            <div>
              <label className={label} htmlFor="addon-name">Pack name</label>
              <input id="addon-name" className={input} maxLength={60} value={draft.name} placeholder="Kitchen Pro Pack" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="addon-price">Price per month (₹)</label>
              <input id="addon-price" className={input} inputMode="decimal" value={draft.monthlyPrice} placeholder="299" onChange={(e) => setDraft({ ...draft, monthlyPrice: e.target.value })} />
            </div>
            <div className="md:col-span-2">
              <label className={label} htmlFor="addon-desc">What&apos;s included</label>
              <input id="addon-desc" className={input} maxLength={240} value={draft.description} placeholder="Auto-Accept Online Orders + Kitchen Inventory & Stock Alerts" onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </div>
          </div>

          <fieldset className="mt-4">
            <legend className={label}>Plans that bundle this pack at no extra cost</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {plans.map((p) => {
                const on = draft.includedPlanIds.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        includedPlanIds: on ? draft.includedPlanIds.filter((id) => id !== p.id) : [...draft.includedPlanIds, p.id],
                      })
                    }
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                      on ? 'border-primary bg-primary/10 text-primary' : 'bg-background text-muted-foreground hover:bg-muted',
                      !p.active && 'border-dashed',
                    )}
                  >
                    {on && <Check size={13} aria-hidden />}
                    {p.name}
                    {!p.active && <span className="text-[10px] uppercase">retired</span>}
                  </button>
                )
              })}
              {plans.length === 0 && <p className="text-sm text-muted-foreground">No plans yet.</p>}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Leave all off for a pack every business buys separately.</p>
          </fieldset>

          <label className="mt-4 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
            Show on the pricing page
          </label>

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              disabled={pending || !draft.name.trim() || !draft.monthlyPrice.trim()}
              onClick={save}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-40"
            >
              <Check size={15} aria-hidden /> Save add-on
            </button>
            <button type="button" onClick={() => setDraft(null)} className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-muted">
              <X size={15} aria-hidden /> Cancel
            </button>
          </div>
        </section>
      )}

      {addons.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Puzzle}
            title="No add-on packs yet"
            description="Add a pack and the Optional Modular Add-Ons table appears under the pricing cards."
          />
        </div>
      ) : (
        <ul className="mt-6 divide-y overflow-hidden rounded-2xl border bg-card">
          {addons.map((a, i) => (
            <li key={a.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4', !a.active && 'bg-muted/40')}>
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex items-center gap-2 font-semibold">
                  {a.name}
                  {!a.active && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Hidden</span>}
                </p>
                <p className="mt-0.5 truncate text-sm text-muted-foreground">{a.description || 'No description'}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {a.includedPlanIds.length > 0 ? `Bundled free in ${a.includedPlanIds.map(planName).join(', ')}` : 'Not bundled in any plan'}
                </p>
              </div>
              <p className="font-bold tabular-nums">+{formatMoney(Math.round(Number(a.monthlyPrice)), a.currency).replace(/\.00$/, '')}/mo</p>
              <div className="flex items-center gap-1.5">
                <div className="flex overflow-hidden rounded-lg border" role="group" aria-label={`Move ${a.name}`}>
                  <button type="button" disabled={pending || i === 0} onClick={() => move(a.id, -1)} aria-label="Move up" className="px-2 py-2 hover:bg-muted disabled:opacity-30">
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" disabled={pending || i === addons.length - 1} onClick={() => move(a.id, 1)} aria-label="Move down" className="border-l px-2 py-2 hover:bg-muted disabled:opacity-30">
                    <ArrowDown size={15} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft({ id: a.id, name: a.name, description: a.description ?? '', monthlyPrice: String(Number(a.monthlyPrice)), active: a.active, includedPlanIds: a.includedPlanIds })}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted"
                >
                  <Pencil size={14} aria-hidden /> Edit
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => setAddonActive(a.id, !a.active), a.active ? 'Hidden from pricing page' : 'Shown on pricing page')}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-40"
                >
                  <Power size={14} aria-hidden /> {a.active ? 'Hide' : 'Show'}
                </button>
                <button type="button" disabled={pending} onClick={() => remove(a)} aria-label={`Delete ${a.name}`} className="rounded-lg border p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40">
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {addons.some((a) => a.active) && (
        <section className="mt-8 rounded-2xl bg-muted p-5 sm:p-8" aria-label="Preview">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Preview — as visitors see it</p>
          <AddOnsSection addons={addons.filter((a) => a.active)} plans={plans.filter((p) => p.active)} />
        </section>
      )}
    </div>
  )
}
