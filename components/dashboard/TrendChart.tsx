'use client'

import { useId, useMemo, useState } from 'react'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils/cn'

type Point = { day: string; net: number; bookings: number }
type Metric = 'net' | 'bookings'

const W = 720
const H = 260
const PAD = { top: 16, right: 16, bottom: 28, left: 52 }

const dayFmt = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...opts }).format(new Date(`${day}T12:00:00Z`))

/** Round the axis max up to a clean 1/2/5 × 10ⁿ so ticks read 0 / 5K / 10K, not 0 / 4,317. */
function niceMax(v: number) {
  if (v <= 0) return 1
  const exp = 10 ** Math.floor(Math.log10(v))
  const f = v / exp
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp
}

const compact = (n: number) =>
  new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

/**
 * Revenue / bookings over the chosen period, with the previous period as a
 * dashed comparison line and a crosshair + tooltip on hover (keyboard: arrow
 * keys). One axis at a time — the toggle swaps the measure, it never plots two.
 */
export function TrendChart({ days, prevDays, currency }: { days: Point[]; prevDays: Point[]; currency: string }) {
  const [metric, setMetric] = useState<Metric>('net')
  const [hover, setHover] = useState<number | null>(null)
  const gid = useId()

  const val = (p: Point | undefined) => (p ? p[metric] : 0)
  const fmt = (n: number) => (metric === 'net' ? formatMoney(n, currency) : String(Math.round(n)))
  const axisFmt = (n: number) => (metric === 'net' ? compact(n) : String(Math.round(n)))

  const geo = useMemo(() => {
    const n = days.length
    const max = niceMax(Math.max(...days.map(val), ...prevDays.map(val), 0))
    const iw = W - PAD.left - PAD.right
    const ih = H - PAD.top - PAD.bottom
    const x = (i: number) => PAD.left + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw)
    const y = (v: number) => PAD.top + ih - (v / max) * ih
    const line = (pts: Point[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(val(p)).toFixed(1)}`).join('')
    const main = line(days)
    return {
      n, max, x, y,
      main,
      area: `${main}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z`,
      prev: line(prevDays.slice(0, n)),
      ticks: [0, 0.25, 0.5, 0.75, 1].map((f) => f * max),
      step: Math.max(1, Math.ceil(n / 7)),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, prevDays, metric])

  const total = days.reduce((a, d) => a + val(d), 0)
  const hasData = days.some((d) => val(d) > 0)
  const h = hover === null ? null : days[hover]
  const hp = hover === null ? undefined : prevDays[hover]

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - PAD.left) / (W - PAD.left - PAD.right)) * (geo.n - 1))
    setHover(Math.min(geo.n - 1, Math.max(0, i)))
  }
  function key(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    setHover((c) => Math.min(geo.n - 1, Math.max(0, (c ?? geo.n - 1) + (e.key === 'ArrowRight' ? 1 : -1))))
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Measure" className="inline-flex rounded-lg border border-border bg-muted p-0.5 text-xs font-semibold">
          {(['net', 'bookings'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={metric === m}
              onClick={() => setMetric(m)}
              className={cn(
                'rounded-md px-3 py-1.5 transition',
                metric === m ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m === 'net' ? 'Revenue' : 'Bookings'}
            </button>
          ))}
        </div>
        <ul className="flex items-center gap-4 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded bg-primary" /> This period · <b className="font-semibold text-foreground">{fmt(total)}</b>
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: 'var(--chart-compare)' }} /> Previous period
          </li>
        </ul>
      </div>

      <div className="relative mt-3">
        {!hasData && (
          <p className="absolute inset-0 z-10 flex items-center justify-center text-sm text-muted-foreground">
            {metric === 'net' ? 'No payments taken in this period yet.' : 'No bookings in this period yet.'}
          </p>
        )}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          role="img"
          tabIndex={0}
          aria-label={`${metric === 'net' ? 'Revenue' : 'Bookings'} per day, ${days.length} days. Use arrow keys to inspect a day.`}
          onPointerMove={move}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={key}
        >
          <defs>
            <linearGradient id={`${gid}-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {geo.ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={geo.y(t)} y2={geo.y(t)} stroke="var(--chart-grid)" strokeWidth="1" />
              <text x={PAD.left - 8} y={geo.y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">
                {axisFmt(t)}
              </text>
            </g>
          ))}
          {days.map((d, i) =>
            i % geo.step === 0 || i === geo.n - 1 ? (
              <text key={d.day} x={geo.x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">
                {dayFmt(d.day, geo.n <= 8 ? { weekday: 'short' } : { day: 'numeric', month: 'short' })}
              </text>
            ) : null,
          )}
          <path d={geo.prev} fill="none" stroke="var(--chart-compare)" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />
          <path d={geo.area} fill={`url(#${gid}-fill)`} />
          <path d={geo.main} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {h && hover !== null && (
            <g>
              <line x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--border-strong)" strokeWidth="1" />
              <circle cx={geo.x(hover)} cy={geo.y(val(h))} r="4.5" fill="var(--primary)" stroke="var(--card)" strokeWidth="2" />
            </g>
          )}
        </svg>

        {h && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-2 z-20 min-w-36 rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-lg"
            style={{
              left: `${(geo.x(hover) / W) * 100}%`,
              transform: `translateX(${hover > geo.n / 2 ? 'calc(-100% - 12px)' : '12px'})`,
            }}
          >
            <p className="font-semibold">{dayFmt(h.day, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
            <p className="mt-1 flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground"><span aria-hidden className="size-2 rounded-full bg-primary" /> This period</span>
              <b className="tabular-nums">{fmt(val(h))}</b>
            </p>
            {hp && (
              <p className="mt-0.5 flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-muted-foreground"><span aria-hidden className="size-2 rounded-full" style={{ background: 'var(--chart-compare)' }} /> {dayFmt(hp.day, { day: 'numeric', month: 'short' })}</span>
                <b className="tabular-nums">{fmt(val(hp))}</b>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
