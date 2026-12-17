'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { TimeInput } from '@/components/ui/TimeInput'

/**
 * A date + 12-hour time picker that reads and writes the same
 * 'YYYY-MM-DDTHH:mm' string `<input type="datetime-local">` used, so callers and
 * server actions are untouched. The native control shows 24-hour time on many
 * devices; this pairs the native date picker with TimeInput (hour · minute ·
 * AM/PM).
 *
 * `value` is 'YYYY-MM-DDTHH:mm' or ''. onChange fires with '' until BOTH halves
 * are chosen, then with the full value — never a half-entered one. `min`/`max`
 * are datetime-local strings; they bound the date picker (the time half is
 * checked by the caller's own validation, as it was with the native input).
 */
export function DateTimeInput({
  value,
  onChange,
  id,
  className,
  disabled,
  min,
  max,
  'aria-label': ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  className?: string
  disabled?: boolean
  min?: string
  max?: string
  'aria-label'?: string
}) {
  const [date, setDate] = useState(value.slice(0, 10))
  const [time, setTime] = useState(value.slice(11, 16))

  // Follow the parent when it sets a complete value from outside (a reset, a
  // reopened form). An empty value keeps whatever half the user has entered.
  useEffect(() => {
    if (value) {
      setDate(value.slice(0, 10))
      setTime(value.slice(11, 16))
    }
  }, [value])

  function emit(d: string, t: string) {
    onChange(d && t ? `${d}T${t}` : '')
  }

  return (
    <div role="group" aria-label={ariaLabel} className="grid gap-2">
      <input
        id={id}
        type="date"
        aria-label="Date"
        className={cn('w-full', className)}
        disabled={disabled}
        value={date}
        min={min?.slice(0, 10)}
        max={max?.slice(0, 10)}
        onChange={(e) => {
          setDate(e.target.value)
          emit(e.target.value, time)
        }}
      />
      <div>
        <TimeInput
          aria-label="Time"
          className={className}
          disabled={disabled}
          value={time}
          onChange={(t) => {
            setTime(t)
            emit(date, t)
          }}
        />
      </div>
    </div>
  )
}
