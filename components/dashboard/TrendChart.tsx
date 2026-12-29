'use client'

import { useId, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils/cn'

type Point = { day: string; net: number; bookings: number }
type Metric = 'net' | 'bookings'

const W = 720
const H = 280
const PAD = { top: 20, right: 12, bottom: 30, left: 48 }
/** Up to this many days the period is drawn as bars; longer ones as a smooth area. */
const BAR_MAX_DAYS = 14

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

/** A bar with only its top corners rounded. */
function barPath(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return ''
  const rr = Math.min(r, w / 2, h)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

/**
 * Revenue / bookings over the chosen period, with the previous period as a
 * dashed comparison line and a tooltip on hover (keyboard: arrow keys). A short
 * period reads best as bars; a long one as a smooth area. One measure at a time
 * — the toggle swaps it, it never plots two on one axis.
 */
export function TrendChart({ days, prevDays, currency }: { days: Point[]; prevDays: Point[]; currency: string }) {
  const [metric, setMetric] = useState<Metric>('net')
  const [hover, setHover] = useState<number | null>(null)
  const gid = useId()

  const val = (p: Point | undefined) => (p ? p[metric] : 0)
  const fmt = (n: number) => (metric === 'net' ? formatMoney(n, currency) : String(Math.round(n)))
  const axisFmt = (n: number) => (metric === 'net' ? compact(n) : String(Math.round(n)))
  const asBars = days.length <= BAR_MAX_DAYS

  const geo = useMemo(() => {
    const n = days.length
    const peak = Math.max(...days.map(val), ...prevDays.map(val), 0)
    // Whole numbers on the bookings axis: a multiple of 4 keeps every tick an integer.
    const max = metric === 'bookings' ? Math.max(4, Math.ceil(peak / 4) * 4) : niceMax(peak)
    const iw = W - PAD.left - PAD.right
    const ih = H - PAD.top - PAD.bottom
    const band = iw / Math.max(n, 1)
    const x = (i: number) => (asBars ? PAD.left + (i + 0.5) * band : PAD.left + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw))
    const y = (v: number) => PAD.top + ih - (v / max) * ih
    const line = (pts: Point[]) =>
      pts.reduce((d, p, i) => {
        if (i === 0) return `M${x(0).toFixed(1)},${y(val(p)).toFixed(1)}`
        const x0 = x(i - 1)
        const x1 = x(i)
        const y0 = y(val(pts[i - 1]))
        const y1 = y(val(p))
        const mid = ((x0 + x1) / 2).toFixed(1)
        // Flat-tangent curve: smooth, and it can never overshoot the data.
        return `${d}C${mid},${y0.toFixed(1)} ${mid},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`
      }, '')
    const main = line(days)
    return {
      n, max, x, y, band, ih,
      main,
      area: n ? `${main}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : '',
      prev: line(prevDays.slice(0, n)),
      ticks: [0, 0.25, 0.5, 0.75, 1].map((f) => f * max),
      step: Math.max(1, Math.ceil(n / 8)),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, prevDays, metric, asBars])

  const total = days.reduce((a, d) => a + val(d), 0)
  const prevTotal = prevDays.slice(0, days.length).reduce((a, d) => a + val(d), 0)
  const change = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null
  const hasData = days.some((d) => val(d) > 0)
  const h = hover === null ? null : days[hover]
  const hp = hover === null ? undefined : prevDays[hover]

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = asBars
      ? Math.floor((px - PAD.left) / geo.band)
      : Math.round(((px - PAD.left) / (W - PAD.left - PAD.right)) * (geo.n - 1))
    setHover(Math.min(geo.n - 1, Math.max(0, i)))
  }
  function key(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    setHover((c) => Math.min(geo.n - 1, Math.max(0, (c ?? geo.n - 1) + (e.key === 'ArrowRight' ? 1 : -1))))
  }

  const barW = Math.min(44, geo.band * 0.52)

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{metric === 'net' ? 'Revenue this period' : 'Bookings this period'}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
            <span className="text-2xl font-bold tabular-nums tracking-tight">{fmt(total)}</span>
            {change === null ? (
              prevTotal === 0 && total > 0 ? (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">New</span>
              ) : null
            ) : (
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                  change > 0.5 && 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400',
                  change < -0.5 && 'bg-destructive/10 text-destructive',
                  Math.abs(change) <= 0.5 && 'bg-muted text-muted-foreground',
                )}
              >
                {change > 0.5 ? <ArrowUpRight size={12} aria-hidden /> : change < -0.5 ? <ArrowDownRight size={12} aria-hidden /> : <Minus size={12} aria-hidden />}
                {Math.abs(change).toFixed(change % 1 === 0 ? 0 : 1)}%
              </span>
            )}
            <span className="text-xs text-muted-foreground">vs {fmt(prevTotal)} before</span>
          </div>
        </div>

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
      </div>

      <div className="relative mt-4">
        {!hasData && (
          <p className="absolute inset-x-0 top-1/2 z-10 -translate-y-1/2 text-center text-sm text-muted-foreground">
            {metric === 'net' ? 'No payments taken in this period yet.' : 'No bookings in this period yet.'}
          </p>
        )}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-pan-y select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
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
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id={`${gid}-bar`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="1" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.6" />
            </linearGradient>
          </defs>

          {geo.ticks.map((t, i) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={geo.y(t)}
                y2={geo.y(t)}
                stroke="var(--chart-grid)"
                strokeWidth="1"
                strokeDasharray={i === 0 ? undefined : '3 5'}
                opacity={i === 0 ? 1 : 0.8}
              />
              <text x={PAD.left - 10} y={geo.y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)" className="tabular-nums">
                {axisFmt(t)}
              </text>
            </g>
          ))}

          {days.map((d, i) =>
            i % geo.step === 0 || i === geo.n - 1 ? (
              <text
                key={d.day}
                x={geo.x(i)}
                y={H - 9}
                textAnchor="middle"
                fontSize="11"
                fontWeight={hover === i ? 600 : 400}
                fill={hover === i ? 'var(--foreground)' : 'var(--muted-foreground)'}
              >
                {dayFmt(d.day, geo.n <= 8 ? { weekday: 'short' } : { day: 'numeric', month: 'short' })}
              </text>
            ) : null,
          )}

          {asBars ? (
            <>
              {hover !== null && (
                <rect x={geo.x(hover) - geo.band / 2} y={PAD.top} width={geo.band} height={geo.ih} rx="8" fill="var(--muted)" opacity="0.55" />
              )}
              {days.map((d, i) => {
                const v = val(d)
                const top = geo.y(v)
                return (
                  <path
                    key={d.day}
                    d={barPath(geo.x(i) - barW / 2, top, barW, geo.y(0) - top, 6)}
                    fill={`url(#${gid}-bar)`}
                    opacity={hover === null || hover === i ? 1 : 0.55}
                    style={{ transition: 'opacity 120ms' }}
                  />
                )
              })}
              <path d={geo.prev} fill="none" stroke="var(--chart-compare)" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />
              {prevDays.slice(0, geo.n).map((p, i) => (
                <circle key={p.day} cx={geo.x(i)} cy={geo.y(val(p))} r="3" fill="var(--card)" stroke="var(--chart-compare)" strokeWidth="1.75" />
              ))}
            </>
          ) : (
            <>
              <path d={geo.prev} fill="none" stroke="var(--chart-compare)" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />
              <path d={geo.area} fill={`url(#${gid}-fill)`} />
              <path d={geo.main} fill="none" stroke="var(--primary)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
              {h && hover !== null && (
                <g>
                  <line x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3 3" />
                  <circle cx={geo.x(hover)} cy={geo.y(val(h))} r="5" fill="var(--primary)" stroke="var(--card)" strokeWidth="2.5" />
                </g>
              )}
            </>
          )}
        </svg>

        {h && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-2 z-20 min-w-40 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs shadow-xl shadow-black/5"
            style={{
              left: `${(geo.x(hover) / W) * 100}%`,
              transform: `translateX(${hover > geo.n / 2 ? 'calc(-100% - 14px)' : '14px'})`,
            }}
          >
            <p className="font-semibold">{dayFmt(h.day, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
            <p className="mt-1.5 flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground"><span aria-hidden className="size-2 rounded-full bg-primary" /> This period</span>
              <b className="tabular-nums">{fmt(val(h))}</b>
            </p>
            {hp && (
              <p className="mt-1 flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-muted-foreground"><span aria-hidden className="size-2 rounded-full" style={{ background: 'var(--chart-compare)' }} /> {dayFmt(hp.day, { day: 'numeric', month: 'short' })}</span>
                <b className="tabular-nums">{fmt(val(hp))}</b>
              </p>
            )}
          </div>
        )}
      </div>

      <ul className="mt-3 flex items-center justify-center gap-5 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-primary" /> This period
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: 'var(--chart-compare)' }} /> Previous period
        </li>
      </ul>
    </div>
  )
}
