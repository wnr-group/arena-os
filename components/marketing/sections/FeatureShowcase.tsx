'use client'

import { useEffect, useRef, useState } from 'react'
import {
  BarChart3,
  Banknote,
  CheckCircle2,
  ChefHat,
  ChevronRight,
  Clock,
  CreditCard,
  Globe,
  QrCode,
  Receipt,
  Smartphone,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { Reveal } from '../ui/Reveal'

const STEPS: {
  title: string
  teaser: string
  headline: string
  bullets: string[]
  Icon: LucideIcon
}[] = [
  {
    title: 'Online storefront',
    teaser: 'Branded booking site & instant QR check-in',
    headline: 'A booking site that fills your calendar while you sleep.',
    bullets: ['Live availability, zero double bookings', 'Online deposits & pay-now at booking', 'QR confirmation & one-scan check-in'],
    Icon: Globe,
  },
  {
    title: 'Walk-ins & POS',
    teaser: 'Elapsed timers, happy hours & GST invoices',
    headline: 'From the first minute to the final GST invoice.',
    bullets: ['Elapsed-time pricing to the paisa', 'Happy hours, weekend & holiday rates', 'Split bills, advances, wallet & UPI'],
    Icon: Receipt,
  },
  {
    title: 'Kitchen & food',
    teaser: 'Live KOT queue & seat-to-tab tagging',
    headline: 'Orders reach the kitchen the moment they are placed.',
    bullets: ['Live kitchen queue with KOT tickets', 'Table service, seat tagging & bill splitting', 'Void and comp approvals for managers'],
    Icon: ChefHat,
  },
  {
    title: 'Team & money',
    teaser: '7-day P&L bar chart & staff rosters',
    headline: 'Know exactly how the business is doing.',
    bullets: ['Revenue, sales & P&L reports with CSV export', 'Attendance, rosters, payroll & payslips', 'Role-based access for every team member'],
    Icon: BarChart3,
  },
]

const STATIONS = [
  { name: 'PS5 Lounge', note: '● 3 stations available', price: '₹150/hr', deposit: '₹150' },
  { name: 'VR Pod', note: '● 2 pods open', price: '₹300/hr', deposit: '₹300' },
]
const SLOTS = ['6:00 PM', '7:00 PM', '8:00 PM']

const PAYMENTS: { id: string; Icon: LucideIcon }[] = [
  { id: 'UPI', Icon: Smartphone },
  { id: 'Card', Icon: CreditCard },
  { id: 'Cash', Icon: Banknote },
  { id: 'Wallet', Icon: Wallet },
]

type Kot = { id: string; age: string; where: string; items: string }
type Col = 'new' | 'prep' | 'ready'
const INITIAL_KOTS: Record<Col, Kot[]> = {
  new: [
    { id: 'KOT #118', age: '1m', where: 'Table 4', items: '2× Nachos, Cola' },
    { id: 'KOT #119', age: 'now', where: 'PS5 · 2', items: '1× Club Burger' },
  ],
  prep: [{ id: 'KOT #117', age: '8m', where: 'Table 2', items: '3× Farm Pizza' }],
  ready: [{ id: 'KOT #116', age: 'Ready', where: 'Court 1', items: '4× Cold Coffee' }],
}

const WEEK = [
  { d: 'M', v: '₹28.5K', h: 44 },
  { d: 'T', v: '₹36.2K', h: 56 },
  { d: 'W', v: '₹32.8K', h: 48 },
  { d: 'T', v: '₹44.9K', h: 72 },
  { d: 'F', v: '₹41.4K', h: 64 },
  { d: 'S', v: '₹50.4K', h: 80 },
  { d: 'S', v: '₹50.4K', h: 80 },
]
const RANGES = {
  '7d': { label: 'last 7 days', total: '₹2,84,600', growth: '14.2%', rev: '₹2.85L', exp: '₹1.72L', net: '₹1.12L' },
  '30d': { label: 'last 30 days', total: '₹11,42,000', growth: '18.6%', rev: '₹11.42L', exp: '₹6.84L', net: '₹4.58L' },
} as const

const cardCls = 'flex flex-1 flex-col justify-between rounded-2xl border border-border-strong bg-card p-5 text-left shadow-[0_16px_36px_-12px_rgba(51,42,43,0.10)] sm:p-6'
const barCls = 'flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-strong/80 bg-white px-4 py-2.5'

/**
 * "The platform" showcase: four workflow step cards on the left (the active one expands into its
 * checklist) and an interactive preview stage on the right that cross-fades between panels.
 * Everything in the panels is demo data.
 */
export function FeatureShowcase() {
  const [step, setStep] = useState(0)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [station, setStation] = useState(0)
  const [slot, setSlot] = useState('7:00 PM')
  const [pay, setPay] = useState('UPI')
  const [kots, setKots] = useState(INITIAL_KOTS)
  const [kdsStatus, setKdsStatus] = useState('Order ready · Table 2')
  const [range, setRange] = useState<keyof typeof RANGES>('7d')

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
  }, [])

  const notify = (msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }

  const advance = (from: 'new' | 'prep', kot: Kot) => {
    const to: Col = from === 'new' ? 'prep' : 'ready'
    setKots((k) => ({ ...k, [from]: k[from].filter((t) => t.id !== kot.id), [to]: [...k[to], kot] }))
    if (to === 'ready') {
      setKdsStatus(`${kot.id} ready for service`)
      notify(`${kot.id} marked Ready for runner pickup!`)
    } else {
      notify(`${kot.id} moved to Preparing!`)
    }
  }

  const stationInfo = STATIONS[station]
  const r = RANGES[range]

  return (
    <section id="features" className="relative scroll-mt-16 overflow-hidden border-t border-border-strong/60 bg-muted py-16 sm:py-20">
      <div className="relative z-10 mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-12 max-w-4xl text-center">
          <Reveal>
            <span className="inline-flex items-center rounded-full border border-primary/35 bg-accent px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-widest text-primary">
              The platform
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h2 className="mt-5 text-2xl font-extrabold leading-[1.18] tracking-tight text-foreground sm:text-3xl lg:whitespace-nowrap lg:text-[34px] xl:text-[36px]">
              Everything your venue needs, <span className="mk-gradient-text">working together.</span>
            </h2>
          </Reveal>
          <Reveal delay={160}>
            <p className="mx-auto mt-4 max-w-2xl text-sm font-medium leading-relaxed text-muted-foreground sm:text-[15px] lg:whitespace-nowrap">
              One calendar, POS, KOT, and P&amp;L — without the duct tape.
            </p>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10">
          {/* LEFT: workflow step cards */}
          <div role="tablist" aria-label="Platform workflow" className="flex h-full flex-col justify-between gap-3 lg:col-span-5">
            {STEPS.map((s, i) => {
              const active = i === step
              return (
                <button
                  key={s.title}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStep(i)}
                  className={cn(
                    'platform-step-card group relative w-full overflow-hidden rounded-2xl border border-border-strong pl-5 text-left sm:pl-6',
                    active
                      ? 'flex flex-1 flex-col justify-center bg-accent/50 p-4 shadow-[0_10px_28px_-10px_rgba(51,42,43,0.09)] sm:p-5 sm:pl-6'
                      : 'bg-white p-3.5 shadow-[0_4px_14px_-6px_rgba(51,42,43,0.05)] hover:bg-accent/50 sm:p-4 sm:pl-6',
                  )}
                >
                  <span className={cn('absolute bottom-3 left-0 top-3 w-1 rounded-r-full bg-primary transition-opacity duration-200', active ? 'opacity-100' : 'opacity-0')} />
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className={cn('text-sm font-extrabold tracking-tight sm:text-[15.5px]', active ? 'text-primary' : 'text-foreground')}>
                      {String(i + 1).padStart(2, '0')} · {s.title}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <s.Icon className={cn('size-4 transition-colors', active ? 'text-primary' : 'text-muted-foreground group-hover:text-primary')} />
                      {!active && <ChevronRight className="size-4 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-primary" />}
                    </span>
                  </div>
                  {active ? (
                    <div className="mt-2.5 w-full border-t border-border-strong pt-2.5">
                      <div className="text-[13.5px] font-extrabold leading-snug tracking-tight text-foreground sm:text-sm">{s.headline}</div>
                      <ul className="mt-2.5 space-y-1.5 text-xs font-medium text-foreground">
                        {s.bullets.map((b) => (
                          <li key={b} className="flex items-center gap-2.5">
                            <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-mint-border bg-success-bg text-[10px] font-bold text-success">✓</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs font-medium text-muted-foreground sm:text-[13px]">{s.teaser}</p>
                  )}
                </button>
              )
            })}
          </div>

          {/* RIGHT: preview stage */}
          <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-3xl border border-border-strong bg-accent p-4 shadow-[0_12px_30px_-12px_rgba(51,42,43,0.07)] sm:p-5 lg:col-span-7">
            <div className="platform-stage h-full">
              {/* PANEL 0: online storefront */}
              <div className="platform-panel flex h-full flex-col justify-between space-y-3.5" data-state={panelState(0, step)} inert={step !== 0}>
                <div className={barCls}>
                  <div className="flex items-center gap-2 text-[12.5px] font-bold text-foreground">
                    <Globe className="size-4 text-primary" />
                    <span>Live Storefront · <span className="font-extrabold">playzone.arenaos.in</span></span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-mint-border bg-success-bg px-3 py-1 text-[11px] font-bold text-success">
                    <QrCode className="size-3.5" /> Instant QR ticket ready
                  </span>
                </div>
                <div className={cardCls}>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-strong pb-3.5">
                      <div>
                        <div className="text-base font-extrabold tracking-tight text-foreground sm:text-[18px]">Play Arena — Customer Booking</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">Open · Until 11:00 PM today</div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-accent px-3 py-1 text-[11px] font-bold text-primary">
                        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                        Interactive Preview · Click station or slot
                      </span>
                    </div>
                    <div className="my-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {STATIONS.map((s, i) => (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() => setStation(i)}
                          className={cn('rounded-xl p-3.5 text-left transition', i === station ? 'border-2 border-primary bg-accent/50' : 'border border-border-strong bg-muted hover:border-primary/45')}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-foreground">{s.name}</span>
                            <span className={cn('rounded-full px-2 py-0.5 text-[10px]', i === station ? 'bg-primary font-bold text-white' : 'border border-border-strong bg-white font-semibold text-muted-foreground')}>
                              {i === station ? 'Selected' : 'Available'}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-success">{s.note}</span>
                            <span className="text-xs font-extrabold text-primary">{s.price}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                    <div className="mb-2 text-xs font-bold text-foreground">Pick an available slot today</div>
                    <div className="mb-4 grid grid-cols-3 gap-2.5">
                      {SLOTS.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSlot(t)}
                          className={cn('rounded-xl py-2 text-xs transition', t === slot ? 'bg-primary font-bold text-white shadow-sm' : 'border border-border-strong bg-muted font-semibold text-muted-foreground hover:border-primary/50')}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between px-0.5 text-[11px] font-medium text-muted-foreground">
                      <span><strong className="text-foreground">{stationInfo.deposit} advance</strong> · Balance at venue</span>
                      <span className="font-semibold text-success">0% UPI commission</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => notify('UPI deposit confirmed & QR ticket dispatched to WhatsApp!')}
                      className="w-full rounded-xl bg-primary py-3 text-[13px] font-bold text-white shadow transition hover:bg-primary-hover sm:text-sm"
                    >
                      Pay {stationInfo.deposit} deposit &amp; confirm {slot} →
                    </button>
                  </div>
                </div>
              </div>

              {/* PANEL 1: walk-ins & POS */}
              <div className="platform-panel flex h-full flex-col justify-between space-y-3.5" data-state={panelState(1, step)} inert={step !== 1}>
                <div className={barCls}>
                  <div className="inline-flex items-center gap-2 rounded-lg border border-border-strong bg-accent px-3 py-1 font-mono text-xs font-bold text-primary">
                    <Clock className="size-3.5" />
                    <span>02:15:08 · Walk-in timer running</span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-mint-border bg-success-bg px-3 py-1 text-[11px] font-bold text-success">● Paid via {pay}</span>
                </div>
                <div className={cardCls}>
                  <div>
                    <div className="flex items-start justify-between border-b border-border-strong pb-3">
                      <div>
                        <div className="text-base font-extrabold tracking-tight text-foreground sm:text-[18px]">Invoice #INV-0142 · PS5 Station 2</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">Automatic session + kitchen tab calculation</div>
                      </div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-primary">GST Ready</span>
                    </div>
                    <div className="space-y-2 border-b border-border-strong py-3 text-[13px] text-foreground">
                      <div className="flex justify-between"><span>Gaming · 2h 15m</span><span className="font-semibold">₹450.00</span></div>
                      <div className="flex justify-between"><span>Extra player × 1</span><span className="font-semibold">₹60.00</span></div>
                      <div className="flex justify-between"><span>Cold coffee × 2</span><span className="font-semibold">₹240.00</span></div>
                      <div className="flex justify-between font-semibold text-success"><span>Happy hour -10%</span><span>-₹75.00</span></div>
                    </div>
                    <div className="space-y-1 border-b border-border-strong py-2.5 text-xs text-muted-foreground">
                      <div className="flex justify-between"><span>CGST 9%</span><span>₹60.75</span></div>
                      <div className="flex justify-between"><span>SGST 9%</span><span>₹60.75</span></div>
                    </div>
                  </div>
                  <div>
                    <div className="mb-4 flex items-center justify-between pt-3">
                      <span className="text-[13px] font-bold text-foreground">Total</span>
                      <span className="text-2xl font-black text-foreground sm:text-3xl">₹796.50</span>
                    </div>
                    <div className="grid grid-cols-4 gap-2.5 text-xs font-bold">
                      {PAYMENTS.map(({ id, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setPay(id)}
                          className={cn('flex flex-col items-center gap-0.5 rounded-xl py-2.5 transition', id === pay ? 'bg-primary text-white shadow-sm' : 'border border-border-strong bg-muted text-foreground hover:border-primary')}
                        >
                          <Icon className="size-4" />
                          {id}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* PANEL 2: kitchen & food */}
              <div className="platform-panel flex h-full flex-col justify-between space-y-3.5" data-state={panelState(2, step)} inert={step !== 2}>
                <div className={barCls}>
                  <div className="text-[12.5px] font-bold text-foreground">Live Kitchen Display · Click any ticket to advance</div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-mint-border bg-success-bg px-3 py-1 text-[11px] font-bold text-success">
                    <CheckCircle2 className="size-3.5" /> {kdsStatus}
                  </span>
                </div>
                <div className={cardCls}>
                  <div className="mb-4 flex items-center justify-between border-b border-border-strong pb-3">
                    <span className="text-base font-extrabold tracking-tight text-foreground sm:text-[18px]">Kitchen Queue (KDS)</span>
                    <span className="text-[11px] font-bold text-primary">Auto-linked to Table &amp; Station tabs</span>
                  </div>
                  <div className="grid flex-1 grid-cols-3 gap-3">
                    {([
                      { col: 'new', label: 'New', head: 'border-border-strong bg-accent text-primary', accent: 'text-primary', hover: 'hover:border-primary' },
                      { col: 'prep', label: 'Preparing', head: 'border-border-strong bg-accent text-warning', accent: 'text-warning', hover: 'hover:border-warning' },
                      { col: 'ready', label: 'Ready', head: 'border-mint-border bg-success-bg text-success', accent: 'text-success', hover: '' },
                    ] as const).map(({ col, label, head, accent, hover }) => (
                      <div key={col}>
                        <div className={cn('mb-2.5 rounded-lg border py-1.5 text-center text-xs font-bold', head)}>
                          {label} ({kots[col].length})
                        </div>
                        <div className="min-h-[160px] space-y-2.5">
                          {kots[col].map((k) => {
                            const body = (
                              <>
                                <div className="flex justify-between text-xs font-bold text-foreground">
                                  <span>{k.id}</span>
                                  <span className={col === 'ready' ? 'text-success' : 'text-muted-foreground'}>{k.age}</span>
                                </div>
                                <div className={cn('text-[11px] font-semibold', accent)}>{k.where}</div>
                                <div className="mt-0.5 text-[11px] text-muted-foreground">{k.items}</div>
                              </>
                            )
                            return col === 'ready' ? (
                              <div key={k.id} className="rounded-xl border border-mint-border bg-muted p-3">{body}</div>
                            ) : (
                              <button
                                key={k.id}
                                type="button"
                                onClick={() => advance(col, k)}
                                className={cn('w-full rounded-xl border border-border-strong bg-muted p-3 text-left transition', hover)}
                              >
                                {body}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* PANEL 3: team & money */}
              <div className="platform-panel flex h-full flex-col justify-between space-y-3.5" data-state={panelState(3, step)} inert={step !== 3}>
                <div className={barCls}>
                  <div className="text-[13px] font-extrabold text-foreground">Revenue &amp; P&amp;L Overview</div>
                  <div className="inline-flex rounded-xl border border-border-strong bg-muted p-0.5">
                    {([['7d', '7 Days'], ['30d', '30 Days']] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRange(id)}
                        className={cn('rounded-lg px-3.5 py-1 text-xs transition', id === range ? 'bg-primary font-bold text-white' : 'font-semibold text-foreground hover:text-primary')}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={cardCls}>
                  <div className="mb-4 flex items-start justify-between">
                    <div>
                      <div className="text-xs font-medium text-muted-foreground">Revenue · {r.label}</div>
                      <div className="mt-1 text-3xl font-black text-foreground sm:text-4xl">{r.total}</div>
                    </div>
                    <span className="inline-flex items-center rounded-full border border-mint-border bg-success-bg px-3 py-1 text-xs font-bold text-success">▲ {r.growth}</span>
                  </div>
                  <div className="grid h-28 grid-cols-7 items-end gap-3 border-b border-border-strong pb-2.5">
                    {WEEK.map((w, i) => (
                      <div key={i} className="group relative flex h-full flex-col items-center justify-end gap-1.5">
                        <span className="absolute -top-6 whitespace-nowrap rounded bg-foreground px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 transition group-hover:opacity-100">{w.v}</span>
                        <div className="w-full rounded-t-md bg-gradient-to-b from-primary/80 to-primary transition group-hover:brightness-110" style={{ height: w.h }} />
                        <span className="text-[11px] font-semibold text-foreground">{w.d}</span>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-4 pt-3">
                    <div><div className="text-xs text-muted-foreground">Revenue</div><div className="text-base font-extrabold text-foreground">{r.rev}</div></div>
                    <div><div className="text-xs text-muted-foreground">Expenses + payroll</div><div className="text-base font-extrabold text-warning">{r.exp}</div></div>
                    <div><div className="text-xs text-muted-foreground">Net profit</div><div className="text-base font-extrabold text-success">{r.net}</div></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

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

function panelState(i: number, step: number) {
  return i === step ? 'active' : i < step ? 'prev' : 'next'
}
