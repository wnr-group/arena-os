'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Bike, ShoppingBag } from 'lucide-react'
import { saveTypedOrderSettings } from '@/lib/actions/typed-orders'

const field = 'w-full bg-transparent py-2 text-base tabular-nums outline-none disabled:cursor-not-allowed'
const fieldWrap = 'flex items-center gap-2 rounded-lg border bg-background px-3 focus-within:ring-2 focus-within:ring-ring'

export function TypedOrderSettingsForm({
  initial,
  currency,
}: {
  currency: string
  initial: { takeawayEnabled: boolean; deliveryEnabled: boolean; defaultDeliveryFee: number; deliveryFeeTaxRate: number }
}) {
  const router = useRouter()
  const [s, setS] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const patch = (p: Partial<typeof s>) => {
    setS((c) => ({ ...c, ...p }))
    setSaved(false)
  }

  const feeOn = s.deliveryEnabled

  return (
    <div className="mt-5 space-y-5">
      <div className="space-y-3">
        <ToggleCard
          icon={<ShoppingBag size={18} />}
          title="Takeaway orders"
          description="Pickup orders go to the kitchen with a Takeaway tag; no table is opened."
          checked={s.takeawayEnabled}
          onChange={(v) => patch({ takeawayEnabled: v })}
        />
        <ToggleCard
          icon={<Bike size={18} />}
          title="Delivery orders"
          description="Needs an address and a phone number; tracked from the kitchen to the doorstep."
          checked={s.deliveryEnabled}
          onChange={(v) => patch({ deliveryEnabled: v })}
        />
      </div>

      <section className={`rounded-xl border bg-card p-4 transition-opacity ${feeOn ? '' : 'opacity-60'}`}>
        <h3 className="text-sm font-semibold">Delivery fee</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{feeOn ? 'Applied to every delivery order.' : 'Turn on delivery orders to set a fee.'}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="delivery-fee" className="text-sm font-medium">Default fee</label>
            <div className={`${fieldWrap} mt-1`}>
              <span className="text-sm text-muted-foreground">{currency}</span>
              <input id="delivery-fee" className={field} disabled={!feeOn} type="number" min={0} step="any" value={s.defaultDeliveryFee} onChange={(e) => patch({ defaultDeliveryFee: Number(e.target.value) })} />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Pre-filled on each delivery; staff can change it per order. Use 0 for free delivery.</p>
          </div>
          <div>
            <label htmlFor="delivery-gst" className="text-sm font-medium">GST on the fee</label>
            <div className={`${fieldWrap} mt-1`}>
              <input id="delivery-gst" className={field} disabled={!feeOn} type="number" min={0} max={100} step="any" value={s.deliveryFeeTaxRate} onChange={(e) => patch({ deliveryFeeTaxRate: Number(e.target.value) })} />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Added on top of the fee, as its own line on the bill.</p>
          </div>
        </div>
      </section>

      <div className="sticky bottom-0 -mx-1 space-y-2 border-t bg-background/95 px-1 pb-1 pt-4 backdrop-blur">
        <div className="flex items-center justify-end gap-3">
        {error && <p className="mr-auto text-sm text-destructive">{error}</p>}
        {saved && !error && <p className="mr-auto text-sm text-emerald-600">Settings saved.</p>}
        <button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveTypedOrderSettings(s)
              if (r.error) {
                setError(r.error)
                setSaved(false)
              } else {
                setError(null)
                setSaved(true)
                router.refresh()
              }
            })
          }
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
        >
          {pending ? 'Saving…' : 'Save'}
        </button>
        </div>
      </div>
    </div>
  )
}

function ToggleCard({
  icon,
  title,
  description,
  checked,
  onChange,
}: {
  icon: React.ReactNode
  title: string
  description: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 transition ${checked ? 'border-primary/40 bg-primary/5' : 'bg-card'}`}>
      <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg ${checked ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
        className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-muted-foreground/30'}`}
      >
        <span className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  )
}
