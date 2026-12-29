'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Check, Coins, Loader2, Power, XCircle } from 'lucide-react'
import { setLowBalanceThreshold, setMessagingEnabled } from '@/lib/actions/messaging'
import type { MessagingView } from '@/lib/messaging/settings'

/**
 * The business's on/off switch, balance and low-balance warning (M42 #3).
 * Everything shown is already decided on the server; the switch is a request,
 * and setMessagingEnabled() re-checks the role and the platform switch.
 */
export function MessagingSettings({ view }: { view: MessagingView }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [threshold, setThreshold] = useState(String(view.lowBalanceThreshold))
  const [saved, setSaved] = useState(false)

  const thresholdValue = Number(threshold)
  const thresholdValid = threshold.trim() !== '' && Number.isInteger(thresholdValue) && thresholdValue >= 0
  const dirty = thresholdValid && thresholdValue !== view.lowBalanceThreshold

  function toggle() {
    setError(null)
    start(async () => {
      const res = await setMessagingEnabled(!view.ownerEnabled)
      if (res.error) setError(res.error)
      router.refresh()
    })
  }

  function saveThreshold() {
    setError(null)
    setSaved(false)
    start(async () => {
      const res = await setLowBalanceThreshold(thresholdValue)
      if (res.error) setError(res.error)
      else setSaved(true)
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {view.platformEnabled && view.state === 'empty' && (
        <div role="alert" className="flex gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
          <XCircle size={18} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
          <div>
            <p className="font-semibold text-destructive">You have no message credits</p>
            <p className="mt-0.5 text-muted-foreground">
              Messages will not be sent until credits are added. Ask us for a top-up below.
            </p>
          </div>
        </div>
      )}
      {view.platformEnabled && view.state === 'low' && (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <div>
            <p className="font-semibold text-amber-700 dark:text-amber-400">Credits are running low</p>
            <p className="mt-0.5 text-muted-foreground">
              {view.balance} left, below your warning level of {view.lowBalanceThreshold}. Ask for a
              top-up before they run out.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="page-enter flex flex-col rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
              <Power size={17} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold leading-5">Send booking messages</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Confirmation and cancellation messages to your customers.
              </p>
            </div>
            {view.platformEnabled && (
              <button
                type="button"
                role="switch"
                aria-checked={view.ownerEnabled}
                aria-label="Send booking messages"
                disabled={pending}
                onClick={toggle}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
                  view.ownerEnabled ? 'bg-primary' : 'bg-muted-foreground/30'
                }`}
              >
                <span
                  className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${
                    view.ownerEnabled ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            )}
          </div>

          <div className="mt-3 flex-1 rounded-lg bg-muted/50 px-3 py-2.5 text-xs leading-relaxed">
            {!view.platformEnabled ? (
              <p className="text-muted-foreground">
                Not enabled for your business yet. Contact us to switch it on, then you can turn it on or off here.
              </p>
            ) : (
              <>
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <span
                    aria-hidden
                    className={`size-2 rounded-full ${view.ownerEnabled ? 'bg-emerald-500' : 'bg-muted-foreground/50'}`}
                  />
                  {view.ownerEnabled ? 'Messages are on' : 'Messages are off'}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  Turning this off stops all sending straight away. Your credits are kept.
                </p>
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </section>

        <section className="page-enter flex flex-col rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
              <Coins size={17} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold leading-5">Message credits</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                WhatsApp uses 1 credit per message. SMS uses 2.
              </p>
            </div>
            <p className="text-right">
              <span className="block text-2xl font-bold leading-none tabular-nums">{view.balance}</span>
              <span className="text-[11px] text-muted-foreground">available</span>
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
            <div>
              <label className="block text-xs font-medium" htmlFor="threshold">
                Warn me when credits fall below
              </label>
              <input
                id="threshold"
                inputMode="numeric"
                value={threshold}
                onChange={(e) => {
                  setThreshold(e.target.value)
                  setSaved(false)
                }}
                className="mt-1 h-9 w-28 rounded-lg border border-border-strong bg-card px-3 text-sm tabular-nums outline-none transition focus:border-primary focus:ring-2 focus:ring-ring"
              />
            </div>
            <button
              type="button"
              onClick={saveThreshold}
              disabled={pending || !dirty}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending && <Loader2 size={14} className="animate-spin" aria-hidden />}
              Save
            </button>
            <p className="min-h-5 pb-2 text-xs" aria-live="polite">
              {!thresholdValid ? (
                <span role="alert" className="text-destructive">
                  Enter a whole number, 0 or more.
                </span>
              ) : saved && !pending ? (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <Check size={13} aria-hidden /> Saved
                </span>
              ) : dirty ? (
                <span className="text-muted-foreground">Unsaved change</span>
              ) : null}
            </p>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            To add credits, contact Arena OS support with the number you want. They are added once payment is received.
          </p>
        </section>
      </div>
    </div>
  )
}
