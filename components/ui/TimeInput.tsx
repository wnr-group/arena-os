'use client'

import { cn } from '@/lib/utils/cn'

/**
 * A 12-hour time picker (hour · minute · AM/PM) that reads and writes a plain
 * 24-hour 'HH:mm' string — the same value `<input type="time">` used, so every
 * caller, server action and database column stays exactly as it was.
 *
 * Why not the native input: `type="time"` renders in the *device's* locale, so
 * the same screen shows 14:30 on one phone and 2:30 PM on the next. Three native
 * selects look the same everywhere and still open the OS wheel on mobile.
 *
 * `value` is 'HH:mm' or '' (nothing chosen). `className` is applied to each of
 * the three selects so the field matches whatever input style the form uses.
 */
export function TimeInput({
  value,
  onChange,
  id,
  className,
  disabled,
  required,
  minuteStep = 1,
  'aria-label': ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  className?: string
  disabled?: boolean
  required?: boolean
  minuteStep?: number
  'aria-label'?: string
}) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  const h24 = match ? Number(match[1]) % 24 : null
  const minute = match ? Number(match[2]) : null
  const period: 'AM' | 'PM' | null = h24 === null ? null : h24 >= 12 ? 'PM' : 'AM'
  const hour12 = h24 === null ? null : h24 % 12 === 0 ? 12 : h24 % 12

  function emit(next: { hour12?: number; minute?: number; period?: 'AM' | 'PM' }) {
    // Picking one part of an empty field fills the rest with 12:00 AM so the
    // value is always a complete, valid time — never a half-entered one.
    const h = next.hour12 ?? hour12 ?? 12
    const m = next.minute ?? minute ?? 0
    const p = next.period ?? period ?? 'AM'
    const base = h % 12
    const hh = p === 'PM' ? base + 12 : base
    onChange(`${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
  }

  // Keep an off-step stored minute (09:07) selectable so opening a form never
  // silently rewrites it.
  const minutes: number[] = []
  for (let m = 0; m < 60; m += minuteStep) minutes.push(m)
  if (minute !== null && !minutes.includes(minute)) {
    minutes.push(minute)
    minutes.sort((a, b) => a - b)
  }

  const select = cn('min-w-0 flex-1 tabular-nums', className)

  return (
    <div role="group" aria-label={ariaLabel} className="flex items-center gap-1.5">
      <select
        id={id}
        aria-label="Hour"
        className={select}
        disabled={disabled}
        required={required}
        value={hour12 ?? ''}
        onChange={(e) => emit({ hour12: Number(e.target.value) })}
      >
        {hour12 === null && <option value="">--</option>}
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span aria-hidden className="text-muted-foreground">
        :
      </span>
      <select
        aria-label="Minute"
        className={select}
        disabled={disabled}
        required={required}
        value={minute ?? ''}
        onChange={(e) => emit({ minute: Number(e.target.value) })}
      >
        {minute === null && <option value="">--</option>}
        {minutes.map((m) => (
          <option key={m} value={m}>
            {String(m).padStart(2, '0')}
          </option>
        ))}
      </select>
      <select
        aria-label="AM or PM"
        className={select}
        disabled={disabled}
        required={required}
        value={period ?? ''}
        onChange={(e) => emit({ period: e.target.value as 'AM' | 'PM' })}
      >
        {period === null && <option value="">--</option>}
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  )
}
