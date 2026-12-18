'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, MessageSquare, XCircle } from 'lucide-react'
import { setLowBalanceThreshold, setMessagingEnabled } from '@/lib/actions/messaging'
import { SettingsCard, SaveBar } from '@/components/settings/SettingsCard'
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
    <>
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

      <SettingsCard
        icon={MessageSquare}
        title="Send booking messages"
        description="Confirmation and cancellation messages to your customers."
      >
        {!view.platformEnabled ? (
          <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">
            Booking messages are not enabled for your business yet. Contact us to get them switched
            on, then you can turn them on or off here.
          </p>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">{view.ownerEnabled ? 'Messages are on' : 'Messages are off'}</p>
              <p className="text-sm text-muted-foreground">
                Turning this off stops all sending straight away. Your credits are kept.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={view.ownerEnabled}
              aria-label="Send booking messages"
              disabled={pending}
              onClick={toggle}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                view.ownerEnabled ? 'bg-primary' : 'bg-muted-foreground/30'
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 size-6 rounded-full bg-white shadow transition-transform ${
                  view.ownerEnabled ? 'translate-x-5' : ''
                }`}
              />
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
      </SettingsCard>

      <SettingsCard
        icon={MessageSquare}
        title="Message credits"
        description="WhatsApp uses 1 credit per message. SMS uses 2 credits per message."
        footer={
          <SaveBar
            onSave={saveThreshold}
            disabled={!dirty}
            pending={pending}
            saved={saved}
            error={thresholdValid ? null : 'Enter a whole number, 0 or more.'}
          />
        }
      >
        <p className="text-4xl font-semibold tabular-nums">{view.balance}</p>
        <p className="text-sm text-muted-foreground">credits available</p>

        <label className="mt-5 block text-sm font-medium" htmlFor="threshold">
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
          className="mt-1 w-32 rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />

        <p className="mt-5 text-sm text-muted-foreground">
          To add credits, contact Arena OS support with the number of credits you want. They are added
          to your account once payment is received.
        </p>
      </SettingsCard>
    </>
  )
}
