import { cn } from '@/lib/utils/cn'
import { formatMoney } from '@/lib/format'
import type { PublicAddon } from '@/lib/platform/plans/addons'
import { Reveal } from '../ui/Reveal'

/**
 * Only this copy is fixed. Pack names, what each includes, prices, order and
 * which plans bundle them all come from the catalogue (/admin/plans/addons).
 */
const HEADING = 'Optional Modular Add-Ons'
const SUBTEXT = 'Add to Lite or Starter anytime — pay only for what you need'
const FOOTNOTE =
  'Growth bundles Kitchen Pro, Employee Pro, Website & Engagement, and Online UPI Bookings at no extra cost. Pro includes all five add-on packs.'

/** The only plan fields this section reads. */
export type AddonPlan = { id: string; name: string }

type Included = { label: string; tone: 'all' | 'some' } | null

/** Index of the lowest plan that bundles any pack: the column reads "Included in <it>+". */
export function baselineIndex(addons: PublicAddon[], plans: AddonPlan[]): number {
  const found = plans.flatMap((p, i) => (addons.some((a) => a.includedPlanIds.includes(p.id)) ? [i] : []))
  return found.length > 0 ? found[0] : -1
}

/**
 * How a pack's bundling reads. "Included" when it is bundled from the baseline
 * plan up to the top (the column header names that plan); "Pro only" when just
 * the top plan has it; "X+" when it starts higher than the baseline; otherwise
 * the plan names. Null when no plan on sale bundles it.
 */
export function includedIn(addon: PublicAddon, plans: AddonPlan[], baseline: number): Included {
  const idx = plans.flatMap((p, i) => (addon.includedPlanIds.includes(p.id) ? [i] : []))
  if (idx.length === 0) return null
  const toTop = idx[idx.length - 1] === plans.length - 1 && idx.every((v, k) => v === idx[0] + k)
  if (toTop && plans.length > 1) {
    if (idx[0] === baseline) return { label: 'Included', tone: 'all' }
    return idx.length === 1
      ? { label: `${plans[idx[0]].name} only`, tone: 'some' }
      : { label: `${plans[idx[0]].name}+`, tone: 'some' }
  }
  return { label: idx.map((i) => plans[i].name).join(', '), tone: 'some' }
}

function IncludedBadge({ included, context }: { included: Included; context?: string }) {
  if (!included) return <span className="text-muted-foreground/60">&mdash;</span>
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
        included.tone === 'all'
          ? 'border-mint-border bg-mint-bg text-mint'
          : 'border-border-strong bg-muted text-primary',
      )}
    >
      {included.tone === 'all' && <span aria-hidden>&#10003;</span>}
      {included.tone === 'all' && context ? `Included in ${context}` : included.label}
    </span>
  )
}

const price = (a: PublicAddon) => `+${formatMoney(Math.round(Number(a.monthlyPrice)), a.currency).replace(/\.00$/, '')}/mo`

export function AddOnsSection({ addons, plans }: { addons: PublicAddon[]; plans: AddonPlan[] }) {
  if (addons.length === 0) return null
  const base = baselineIndex(addons, plans)
  const baseLabel = base >= 0 ? `${plans[base].name}${base < plans.length - 1 ? '+' : ''}` : undefined

  return (
    <Reveal delay={120}>
      <div className="mt-14">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-extrabold tracking-tight text-foreground sm:text-xl">{HEADING}</h3>
          <span className="text-xs font-medium text-muted-foreground">{SUBTEXT}</span>
        </div>

        {/* Desktop: the table. */}
        <div className="hidden overflow-hidden overflow-x-auto rounded-2xl border border-border-strong bg-card shadow-sm md:block">
          <table className="w-full min-w-[700px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border-strong bg-accent text-[11px] font-extrabold uppercase tracking-wider text-primary">
                <th scope="col" className="w-[24%] px-5 py-3">Pack</th>
                <th scope="col" className="px-5 py-3">What&rsquo;s included</th>
                <th scope="col" className="w-[18%] whitespace-nowrap px-5 py-3 text-center">
                  {baseLabel ? `Included in ${baseLabel}` : 'Included with'}
                </th>
                <th scope="col" className="w-[14%] px-5 py-3 text-right">Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-strong text-xs sm:text-[13px]">
              {addons.map((a, i) => (
                <tr key={a.id} className={cn('transition hover:bg-muted', i % 2 === 0 ? 'bg-card' : 'bg-muted/50')}>
                  <th scope="row" className="px-5 py-3 font-bold text-foreground">{a.name}</th>
                  <td className="px-5 py-3 text-muted-foreground">{a.description}</td>
                  <td className="px-5 py-3 text-center"><IncludedBadge included={includedIn(a, plans, base)} /></td>
                  <td className="whitespace-nowrap px-5 py-3 text-right font-extrabold text-primary">{price(a)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile: one card per pack. */}
        <ul className="space-y-3 md:hidden">
          {addons.map((a) => (
            <li key={a.id} className="rounded-2xl border border-border-strong bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <p className="font-bold text-foreground">{a.name}</p>
                <p className="shrink-0 font-extrabold text-primary">{price(a)}</p>
              </div>
              {a.description && <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{a.description}</p>}
              <div className="mt-3"><IncludedBadge included={includedIn(a, plans, base)} context={baseLabel} /></div>
            </li>
          ))}
        </ul>

        <p className="mt-3.5 text-xs text-muted-foreground">{FOOTNOTE}</p>
      </div>
    </Reveal>
  )
}
