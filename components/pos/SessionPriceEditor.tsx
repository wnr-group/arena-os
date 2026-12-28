'use client'

import { useState } from 'react'
import { AlertTriangle, Pencil } from 'lucide-react'
import { describeSessionDifference, sessionPriceNeedsConfirmation } from '@/lib/billing/pricing'

const REASON_MIN = 3
const REASON_MAX = 500

/**
 * "Edit price" for a timed session's charge (M45 #3). Shows the app's computed
 * price, lets staff key the final charge before tax plus a required reason,
 * states the gap in plain words, and asks once more when the figure is more than
 * double or less than half of the computed price (a 3000-for-300 typo).
 *
 * Presentation only: the figure and reason go up through onApply; the server
 * re-prices the preview and re-validates everything when the bill is raised.
 */
export function SessionPriceEditor({
  computed,
  applied,
  reason,
  money,
  disabled,
  error,
  onApply,
  onClear,
}: {
  /** The app's price for the session, before tax. */
  computed: number
  /** The price currently being previewed, or null for the computed one. */
  applied: number | null
  /** The reason already entered for the previewed price. */
  reason: string
  money: (n: number) => string
  disabled: boolean
  /** Why the last requested price could not be previewed. */
  error: string | null
  onApply: (amount: number, reason: string) => void
  onClear: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [amountText, setAmountText] = useState('')
  const [reasonText, setReasonText] = useState('')

  const amount = Number(amountText)
  const amountValid = amountText.trim() !== '' && Number.isFinite(amount) && amount >= 0
  const reasonValid = reasonText.trim().length >= REASON_MIN
  const needsConfirm = amountValid && sessionPriceNeedsConfirmation(computed, amount)

  function open() {
    setAmountText(applied !== null ? String(applied) : '')
    setReasonText(reason)
    setEditing(true)
  }

  function submit() {
    if (!amountValid || !reasonValid) return
    // The warning is already on screen when the figure is unusual, and the
    // button then reads "Yes, use this price" - pressing it IS the confirmation.
    onApply(amount, reasonText.trim())
    setEditing(false)
  }

  const field =
    'min-h-11 w-full rounded-md border bg-background px-3 py-2 text-base outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-50 sm:text-sm'

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Session charge (before tax)</p>
          <p className="text-xs text-muted-foreground">
            {applied !== null ? `App price ${money(computed)}` : 'App price'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-base font-semibold tabular-nums">{money(applied ?? computed)}</span>
          {!editing && (
            <button
              type="button"
              onClick={open}
              disabled={disabled}
              className="inline-flex min-h-9 items-center gap-1 rounded-md border px-2.5 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
            >
              <Pencil size={14} aria-hidden /> Edit price
            </button>
          )}
        </div>
      </div>

      {applied !== null && !editing && (
        <p className="mt-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{describeSessionDifference(computed, applied, money)}.</span>{' '}
          Membership and promo apply to food and add-ons only.{' '}
          <button type="button" onClick={onClear} disabled={disabled} className="underline">
            Back to app price
          </button>
        </p>
      )}
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}

      {editing && (
        <div className="mt-3 space-y-3 rounded-md border bg-muted/30 p-3">
          <div>
            <label htmlFor="session-price" className="text-sm font-medium">
              Final session charge (before tax)
            </label>
            <input
              id="session-price"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              autoFocus
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              disabled={disabled}
              className={`mt-1 ${field}`}
            />
            {amountValid && (
              <p className="mt-1 text-xs font-medium text-foreground" aria-live="polite">
                {describeSessionDifference(computed, amount, money)}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="session-price-reason" className="text-sm font-medium">
              Reason (required)
            </label>
            <input
              id="session-price-reason"
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              disabled={disabled}
              maxLength={REASON_MAX}
              placeholder="e.g. Regular customer, flat rate agreed"
              className={`mt-1 ${field}`}
            />
          </div>

          {needsConfirm && (
            <div
              role="alert"
              className="flex gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-sm text-foreground"
            >
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
              <p>
                {money(amount)} is {amount > computed ? 'more than double' : 'less than half'} of the app price (
                {money(computed)}). Check it is not a typo, then confirm.
              </p>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={disabled}
              className="min-h-11 rounded-md border px-3 py-2 text-sm font-medium transition hover:bg-muted disabled:opacity-50 sm:min-h-9"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={disabled || !amountValid || !reasonValid}
              className="min-h-11 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50 sm:min-h-9"
            >
              {needsConfirm ? 'Yes, use this price' : 'Set price'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
