'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, LayoutDashboard, Smartphone, X } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { EXPLORE_SANDBOX_EVENT } from '../ExploreSandboxButton'
import { POS_SLIDES, type PosRow } from './pos-carousel-data'

const AUTOPLAY_MS = 4500
const SANDBOX_MS = 2800
const COUNT = POS_SLIDES.length

type Tab = 'owner' | 'customer'

const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (sec: number) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`
const parse = (hms: string) => hms.split(':').reduce((acc, p) => acc * 60 + Number(p), 0)

/** A session timer that ticks every second: counts up from its start value, or down towards zero. */
function LiveTimer({ start, dir, className }: { start: string; dir: 'up' | 'down'; className: string }) {
  const [sec, setSec] = useState(() => parse(start))
  useEffect(() => {
    const t = setInterval(() => setSec((s) => (dir === 'up' ? s + 1 : Math.max(0, s - 1))), 1000)
    return () => clearInterval(t)
  }, [dir])
  return <span className={className}>{fmt(sec)}</span>
}

function Row({ row, onAction }: { row: PosRow; onAction: (msg: string) => void }) {
  const valueCls = cn('text-xs font-mono font-bold', row.valCls)
  return (
    <div className="pos-row-card flex items-center justify-between gap-3 rounded-xl px-4 py-3 transition">
      <div className="flex min-w-0 items-center gap-3">
        <div className={cn('flex h-9 min-w-[54px] items-center justify-center whitespace-nowrap rounded-lg border px-2 text-[11px] font-black', row.tagCls)}>
          {row.tag}
        </div>
        <div className="min-w-0">
          <div className="truncate text-xs font-bold text-[#2c1b21] sm:text-sm">{row.name}</div>
          <div className="truncate text-[11px] text-[#7d6d73]">{row.sub}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {row.live ? <LiveTimer start={row.val} dir={row.live} className={valueCls} /> : <span className={valueCls}>{row.val}</span>}
        <button
          type="button"
          onClick={() => onAction(row.toast)}
          className={cn('whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] font-bold shadow-sm transition', row.btnCls)}
        >
          {row.btn}
        </button>
      </div>
    </div>
  )
}

/**
 * Multi-venue POS showcase that sits directly under the hero: five product mock-ups in a depth carousel
 * (active card centred, two neighbours scaled back on each side). Each card flips between the venue
 * manager POS and the customer booking app. Autoplays, pauses on hover, click a side card or use the
 * arrows / dots to move. Everything on the cards is demo data.
 */
export function PosCarousel() {
  const [index, setIndex] = useState(2)
  const [hover, setHover] = useState(false)
  const [tabs, setTabs] = useState<Tab[]>(() => POS_SLIDES.map(() => 'owner'))
  const [toast, setToast] = useState<string | null>(null)
  const [sandboxOpen, setSandboxOpen] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const [stageH, setStageH] = useState(480)
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const go = useCallback((i: number) => setIndex(((i % COUNT) + COUNT) % COUNT), [])

  // Autoplay. Restarting on every index change also resets the clock after a manual move.
  useEffect(() => {
    if (hover) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => setIndex((i) => (i + 1) % COUNT), AUTOPLAY_MS)
    return () => clearTimeout(t)
  }, [index, hover])

  // The stage is as tall as the centred card (cards are absolutely positioned).
  const measure = useCallback(() => {
    const el = cardRefs.current[index]
    if (el) setStageH(Math.max(el.offsetHeight + 16, 480))
  }, [index])
  useLayoutEffect(measure, [measure, tabs])
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure])

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
  }, [])

  const notify = (msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }
  const setTab = (i: number, tab: Tab) => setTabs((prev) => prev.map((t, n) => (n === i ? tab : t)))

  const closeSandbox = () => {
    setSandboxOpen(false)
    notify('Interactive Arena OS Sandbox ready — switch venues or toggle Customer App!')
  }
  const closeSandboxRef = useRef(closeSandbox)
  useEffect(() => {
    closeSandboxRef.current = closeSandbox
  })

  // The hero's "Explore Live Sandbox": show the venue-manager POS on the current card, bring the carousel into view
  // and flash a short walkthrough modal.
  useEffect(() => {
    const onExplore = () => {
      setTabs((prev) => prev.map((t, n) => (n === index ? 'owner' : t)))
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      sectionRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
      setSandboxOpen(true)
    }
    window.addEventListener(EXPLORE_SANDBOX_EVENT, onExplore)
    return () => window.removeEventListener(EXPLORE_SANDBOX_EVENT, onExplore)
  }, [index])

  useEffect(() => {
    if (!sandboxOpen) return
    const t = setTimeout(() => closeSandboxRef.current(), SANDBOX_MS)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSandboxRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [sandboxOpen])

  return (
    <section
      ref={sectionRef}
      id="pos-carousel-section"
      aria-roledescription="carousel"
      aria-label="Arena OS for every kind of venue, product preview"
      className="relative overflow-hidden bg-white py-16 sm:py-20"
    >
      <div className="mk-grid-bg pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -top-24 left-[12%] size-[34rem] rounded-full bg-[#8b2242]/10 blur-3xl" />
      <div className="pointer-events-none absolute right-[10%] top-10 size-[30rem] rounded-full bg-[#d49a3a]/10 blur-3xl" />

      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-7 flex justify-center">
          <div
            role="tablist"
            aria-label="Select venue type"
            className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-[#e6d3d8] bg-white/95 p-1.5 shadow-sm"
          >
            {POS_SLIDES.map((s, i) => (
              <button
                key={s.tab}
                type="button"
                role="tab"
                aria-selected={i === index}
                onClick={() => go(i)}
                className={cn(
                  'rounded-xl px-3.5 py-1.5 text-xs transition',
                  i === index ? 'bg-[#8b2242] font-bold text-white shadow-sm' : 'font-semibold text-[#7d6d73] hover:bg-[#faf7f7] hover:text-[#2c1b21]',
                )}
              >
                {s.tab}
              </button>
            ))}
          </div>
        </div>

        <div
          className="pos-carousel-viewport"
          style={{ minHeight: stageH }}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
        >
          {POS_SLIDES.map((s, i) => {
            const offset = ((i - index + COUNT + 2) % COUNT) - 2
            const active = offset === 0
            const tab = tabs[i]
            return (
              <div
                key={s.label}
                ref={(el) => {
                  cardRefs.current[i] = el
                }}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${COUNT}: ${s.label}`}
                inert={!active}
                data-offset={offset}
                onClick={() => {
                  if (!active) go(i)
                }}
                className="pos-carousel-card pos-window rounded-2xl p-5 text-left text-[#2c1b21] sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f2e3e6] pb-3.5">
                  <div className="flex items-center gap-2">
                    <span className="pos-window-dots mr-1 flex items-center gap-1.5">
                      <span className="inline-block size-2.5 rounded-full bg-rose-400" />
                      <span className="inline-block size-2.5 rounded-full bg-amber-400" />
                      <span className="inline-block size-2.5 rounded-full bg-emerald-400" />
                    </span>
                    <span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold tracking-tight text-white shadow-sm', s.badge)}>
                      {s.label}
                    </span>
                  </div>

                  <div className="pos-active-controls flex items-center rounded-xl border border-[#e6d3d8] bg-white/90 p-1 shadow-sm">
                    {([
                      { id: 'owner', label: 'Venue Manager POS', Icon: LayoutDashboard },
                      { id: 'customer', label: 'Customer App', Icon: Smartphone },
                    ] as const).map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTab(i, id)}
                        className={cn(
                          'rounded-lg px-3 py-1 text-[11px] transition',
                          tab === id ? 'bg-[#8b2242] font-bold text-white shadow' : 'font-semibold text-[#6f1a34] hover:text-[#8b2242]',
                        )}
                      >
                        <Icon className="mr-1 inline size-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="pos-side-badge hidden items-center gap-1.5">
                    <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm', s.badge)}>{s.label}</span>
                  </div>
                </div>

                <div className="pos-card-body flex min-h-[385px] flex-col justify-between">
                  {tab === 'owner' ? (
                    <div className="pt-4">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xl font-black leading-none tracking-tight text-[#2c1b21] sm:text-[26px]">{s.listTitle}</h3>
                        <span className="rounded-full border border-[#d8ecdf] bg-[#e9f6ee] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#2f8055]">
                          {s.status}
                        </span>
                      </div>
                      <div className="mb-5 grid grid-cols-3 gap-3">
                        {s.kpis.map(([label, value]) => (
                          <div key={label} className="pos-kpi-card rounded-xl p-3.5">
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#7d6d73]">{label}</span>
                            <div className="mt-1 text-xl font-black text-[#2c1b21]">{value}</div>
                          </div>
                        ))}
                      </div>
                      <div className="space-y-2.5">
                        {s.rows.map((r) => (
                          <Row key={r.tag} row={r} onAction={notify} />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="pt-4">
                      <div className="mx-auto max-w-sm rounded-2xl border border-[#e6d3d8] bg-white p-5 text-left text-[#2c1b21] shadow-md">
                        <div className="flex items-center justify-between border-b border-[#f2e3e6] pb-3">
                          <div className="flex items-center gap-2">
                            <div className={cn('flex size-6 items-center justify-center rounded-md text-[10px] font-bold text-white', s.shopBadge)}>{s.shopInitial}</div>
                            <span className="text-xs font-bold">{s.shop}</span>
                          </div>
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">{s.shopStatus}</span>
                        </div>
                        <div className="mt-3.5">
                          <span className="text-xs font-semibold">{s.pickTitle}</span>
                          <div className="mt-2 grid grid-cols-2 gap-2.5">
                            {s.options.map(([name, price], n) => (
                              <div
                                key={name}
                                className={cn('rounded-xl p-3 text-xs', n === 0 ? 'border-2 border-[#8b2242] bg-[#fceef1]/50 shadow-sm' : 'border border-[#e6d3d8] bg-[#faf7f7]')}
                              >
                                <div className="font-bold">{name}</div>
                                <div className={cn('mt-0.5 text-[11px]', n === 0 ? 'font-bold text-[#8b2242]' : 'font-medium text-[#7d6d73]')}>{price}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="mt-3.5 flex gap-2">
                          {s.times.map((t, n) => (
                            <span
                              key={t}
                              className={cn(
                                'rounded-lg px-3 py-1.5 text-xs',
                                n === s.activeTime ? 'bg-[#8b2242] font-bold text-white shadow-sm' : 'border border-[#e6d3d8] bg-[#faf7f7] text-[#7d6d73]',
                              )}
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                        <div className="mt-4 border-t border-[#f2e3e6] pt-3.5">
                          <div className="mb-2.5 flex items-center justify-between text-xs">
                            <span className="text-[#7d6d73]">{s.depLabel}</span>
                            <span className="font-bold">{s.depAmt}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => notify(s.bookToast)}
                            className="w-full rounded-xl bg-[#8b2242] py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#6f1a34]"
                          >
                            {s.bookBtn}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-4">
          <button
            type="button"
            aria-label="Previous venue"
            onClick={() => go(index - 1)}
            className="flex size-9 items-center justify-center rounded-full border border-[#e6d3d8] bg-white text-[#2c1b21] shadow-sm transition hover:border-[#8b2242]/50"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div className="flex items-center gap-2">
            {POS_SLIDES.map((s, i) => (
              <button
                key={s.label}
                type="button"
                aria-label={`Show ${s.label}`}
                aria-current={i === index}
                onClick={() => go(i)}
                className={cn('h-2.5 rounded-full transition-all', i === index ? 'w-7 bg-[#8b2242]' : 'w-2.5 bg-[#e6d3d8] hover:bg-[#8b2242]/50')}
              />
            ))}
          </div>
          <button
            type="button"
            aria-label="Next venue"
            onClick={() => go(index + 1)}
            className="flex size-9 items-center justify-center rounded-full border border-[#e6d3d8] bg-white text-[#2c1b21] shadow-sm transition hover:border-[#8b2242]/50"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {sandboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sandbox-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSandbox()
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-foreground/70 p-4 backdrop-blur-sm"
        >
          <div className="mk-sandbox-card relative w-full max-w-md overflow-hidden rounded-3xl border border-border-strong bg-card p-7 text-center text-foreground shadow-2xl sm:p-8">
            <button
              type="button"
              onClick={closeSandbox}
              aria-label="Close sandbox walkthrough"
              className="absolute right-4 top-4 z-20 rounded-xl p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <X size={16} />
            </button>
            <div className="relative z-10">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border-strong bg-accent px-3 py-1 text-[10.5px] font-bold uppercase tracking-widest text-primary">
                <span className="size-2 animate-ping rounded-full bg-primary" />
                <span>Live Interactive Sandbox</span>
              </div>
              <h3 id="sandbox-title" className="text-2xl font-extrabold tracking-tight">
                Walking through <span className="mk-gradient-text">Arena OS</span>
              </h3>
              <p className="mt-1.5 text-xs text-muted-foreground sm:text-[13px]">
                Initializing multi-venue timers, live KOT kitchen routing &amp; GST billing view...
              </p>
              <div className="mt-6 space-y-3 rounded-2xl border border-border-strong bg-muted p-4 text-left">
                <div className="grid grid-cols-3 gap-2.5">
                  {[0, 1, 2].map((n) => (
                    <div key={n} className="mk-sandbox-line h-12 rounded-xl border border-border-strong" />
                  ))}
                </div>
                <div className="mk-sandbox-line h-9 rounded-xl border border-border-strong" />
                <div className="mk-sandbox-line h-9 rounded-xl border border-border-strong" />
              </div>
              <button
                type="button"
                onClick={closeSandbox}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-xs font-bold text-primary-foreground shadow-md transition hover:bg-primary-hover sm:text-[13px]"
              >
                <span>Enter Live Sandbox</span>
                <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        role="status"
        className={cn(
          'mk-dark pointer-events-none fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-xl border border-[#e3b565]/40 px-4 py-3 text-xs text-white shadow-2xl transition-all duration-300',
          toast ? 'translate-y-0 opacity-100' : 'translate-y-20 opacity-0',
        )}
      >
        <CheckCircle2 className="size-4 shrink-0 text-[#e3b565]" />
        <span className="font-medium">{toast ?? ''}</span>
      </div>
    </section>
  )
}
