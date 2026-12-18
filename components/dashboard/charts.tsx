import { formatHour12 } from '@/lib/format'

/** Server-rendered SVG charts — no chart library, same approach as the Reports pages. */

/** 12-point trend line for a KPI card. Decorative: the card's number carries the value. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const W = 120
  const H = 32
  const max = Math.max(...values, 0)
  if (values.length < 2 || max === 0) return <div aria-hidden className={className} />
  const x = (i: number) => (i / (values.length - 1)) * (W - 6) + 3
  const y = (v: number) => H - 4 - (v / max) * (H - 8)
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const last = values.length - 1
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className={className} preserveAspectRatio="none">
      <path d={d} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={x(last)} cy={y(values[last])} r="3.5" fill="var(--primary)" stroke="var(--card)" strokeWidth="2" />
    </svg>
  )
}

export type Slice = { label: string; value: number; color: string }

/**
 * Where the money came from. A donut with a 2px surface gap between arcs, the
 * total in the middle, and a legend carrying every value + share — so identity
 * never rests on colour alone.
 */
export function SourceDonut({ slices, total, format }: { slices: Slice[]; total: number; format: (n: number) => string }) {
  const R = 54
  const C = 2 * Math.PI * R
  const live = slices.filter((s) => s.value > 0)
  let offset = 0
  return (
    <div className="flex flex-col items-center gap-5">
      <svg viewBox="0 0 140 140" className="size-36 shrink-0 -rotate-90" role="img" aria-label="Revenue by source">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--chart-grid)" strokeWidth="16" />
        {total > 0 &&
          live.map((s) => {
            const len = (s.value / total) * C
            const el = (
              <circle
                key={s.label}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(len - (live.length > 1 ? 2 : 0), 0)} ${C}`}
                strokeDashoffset={-offset}
              >
                <title>{`${s.label}: ${format(s.value)}`}</title>
              </circle>
            )
            offset += len
            return el
          })}
        <g className="rotate-90" style={{ transformOrigin: '70px 70px' }}>
          <text x="70" y="68" textAnchor="middle" fontSize="9" fill="var(--muted-foreground)">Total</text>
          <text x="70" y="84" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--foreground)">
            {new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(total)}
          </text>
        </g>
      </svg>
      <ul className="w-full min-w-0 flex-1 space-y-2.5 text-sm">
        {slices.map((s) => (
          <li key={s.label} className="flex items-center gap-2.5">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{s.label}</span>
            <span className="font-semibold tabular-nums">{format(s.value)}</span>
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
              {total > 0 ? `${Math.round((s.value / total) * 100)}%` : '—'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Bookings starting per hour of day. The busiest hour is solid; the rest are a quiet tint. */
export function HourColumns({ hours }: { hours: { hour: number; bookings: number }[] }) {
  // Trim the empty small hours so the chart spends its width on trading hours.
  const active = hours.filter((h) => h.bookings > 0).map((h) => h.hour)
  const from = active.length ? Math.max(0, Math.min(...active) - 1) : 8
  const to = active.length ? Math.min(23, Math.max(...active) + 1) : 22
  const shown = hours.filter((h) => h.hour >= from && h.hour <= to)
  const max = Math.max(...shown.map((h) => h.bookings), 0)
  const peak = shown.find((h) => h.bookings === max && max > 0)
  if (max === 0) return <p className="py-10 text-center text-sm text-muted-foreground">No bookings in this period yet.</p>
  return (
    <div>
      <p className="text-sm text-muted-foreground">
        Busiest at <b className="text-foreground">{formatHour12(peak!.hour)}</b> · {peak!.bookings} booking{peak!.bookings === 1 ? '' : 's'}
      </p>
      <ul className="mt-4 flex h-40 items-end gap-1" aria-label="Bookings by hour">
        {shown.map((h) => (
          <li key={h.hour} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${formatHour12(h.hour)}: ${h.bookings} booking${h.bookings === 1 ? '' : 's'}`}>
            <span
              className="w-full max-w-6 rounded-t-[4px] transition-opacity group-hover:opacity-100"
              style={{
                height: `${h.bookings === 0 ? 2 : Math.max(6, (h.bookings / max) * 100)}%`,
                background: 'var(--primary)',
                opacity: h === peak ? 1 : h.bookings === 0 ? 0.12 : 0.4,
              }}
            />
            <span className="text-[10px] tabular-nums text-muted-foreground">{shown.length > 14 && h.hour % 2 ? '' : formatHour12(h.hour).replace(' ', '')}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Ranked horizontal bars, value at the tip. */
export function RankedBars({ rows, unit }: { rows: { label: string; sub?: string; value: number; display: string }[]; unit?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 0)
  if (rows.length === 0 || max === 0) return <p className="py-10 text-center text-sm text-muted-foreground">Nothing booked in this period yet.</p>
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${r.display}${unit ? ` ${unit}` : ''}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">
              {r.label}
              {r.sub && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.sub}</span>}
            </span>
            <span className="shrink-0 text-xs font-semibold tabular-nums">{r.display}{unit ? ` ${unit}` : ''}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full" style={{ background: 'var(--chart-grid)' }}>
            <div className="h-2 rounded-full" style={{ width: `${Math.max(3, (r.value / max) * 100)}%`, background: 'var(--primary)' }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
