'use client'

import { useState } from 'react'
import {
  Award,
  CalendarDays,
  ChevronDown,
  Cpu,
  GitBranch,
  Lightbulb,
  Lock,
  MapPin,
  QrCode,
  ShieldCheck,
  Smartphone,
  Timer,
  Trophy,
  Wallet,
  Wifi,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { Reveal } from '../ui/Reveal'
import { SectionHeading } from '../ui/SectionHeading'

/* ── tiny product visuals, drawn in markup so they stay crisp and on-brand ── */

function Switch({ on }: { on?: boolean }) {
  return (
    <span className={cn('relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors', on ? 'bg-primary' : 'bg-border-strong')}>
      <span className={cn('absolute size-2.5 rounded-full bg-white shadow-sm transition-all', on ? 'left-[calc(100%-0.7rem)]' : 'left-0.5')} />
    </span>
  )
}

const miniCard = 'rounded-xl border border-border bg-card shadow-md shadow-primary/10'

/** Two live switches, as on the real dashboard: toggling flips the label under each one. */
function HardwareVisual() {
  const [lock, setLock] = useState(true)
  const [relay, setRelay] = useState(true)
  const rows = [
    { icon: Lock, label: 'Console Lock', on: lock, onText: 'Auto-lock at session end', toggle: () => setLock((v) => !v), tone: 'text-primary' },
    { icon: Lightbulb, label: 'Lighting Relay 1', on: relay, onText: 'ON', toggle: () => setRelay((v) => !v), tone: 'text-success' },
  ]
  return (
    <div className={cn(miniCard, 'w-52 space-y-1.5 p-2')}>
      {rows.map(({ icon: Icon, label, on, onText, toggle, tone }) => (
        <button
          key={label}
          type="button"
          role="switch"
          aria-checked={on}
          onClick={toggle}
          className="flex w-full items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-left transition hover:border-primary/40"
        >
          <Icon size={13} className={tone} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-[11px] font-bold">{label}</p>
            <p className={cn('text-[9px] font-semibold', on ? tone : 'text-muted-foreground')}>{on ? onText : 'Paused'}</p>
          </div>
          <Switch on={on} />
        </button>
      ))}
    </div>
  )
}

function HappyHourVisual() {
  return (
    <div className={cn(miniCard, 'flex items-center gap-2 px-2.5 py-2')}>
      <span className="rounded-md bg-success px-1.5 py-0.5 text-[10px] font-extrabold text-primary-foreground">-20%</span>
      <p className="text-[11px] font-bold leading-tight">Happy Hour 4–7 PM</p>
    </div>
  )
}

/** A gold VIP membership card: VIP mark, award rosette, text lines and fine foil lines across a glossy gold face. */
function MembershipVisual() {
  return (
    <div className="relative h-[4.9rem] w-[7.25rem] overflow-hidden rounded-xl bg-gradient-to-br from-[#f7e4a9] via-[#ebc97b] to-[#d9ae55] shadow-lg shadow-[#d9ae55]/40">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_70%,rgba(255,255,255,0.45),transparent_60%)]" />
      <svg viewBox="0 0 100 68" className="absolute inset-0 size-full" fill="none" aria-hidden>
        <path d="M36 0 C 55 20, 75 45, 100 62" stroke="#b8892f" strokeOpacity=".45" strokeWidth=".5" />
        <path d="M58 0 C 64 20, 73 38, 69 68" stroke="#b8892f" strokeOpacity=".4" strokeWidth=".5" />
      </svg>
      <p className="absolute left-3 top-2.5 text-[11px] font-extrabold leading-none tracking-tight text-[#8a5f14]">VIP</p>
      <svg viewBox="0 0 24 24" className="absolute right-2.5 top-2 size-6" aria-hidden>
        <circle cx="12" cy="9" r="6.5" fill="#c79a42" fillOpacity=".3" stroke="#a87a25" strokeOpacity=".5" strokeWidth=".6" />
        <path d="M8.6 11.2 8 7.4l2.3 1.6L12 6.4l1.7 2.6L16 7.4l-.6 3.8Z" fill="#8a5f14" />
        <path d="M9 14.6 7.2 21.5 10.2 19.4 11.7 21.5 12 15.6ZM15 14.6 16.8 21.5 13.8 19.4 12.3 21.5 12 15.6Z" fill="#8a5f14" />
      </svg>
      <span className="absolute bottom-3.5 left-3 h-[3px] w-[3.4rem] rounded-full bg-[#b8892f]/45" />
      <span className="absolute bottom-2 left-3 h-[3px] w-[2.1rem] rounded-full bg-[#b8892f]/45" />
    </div>
  )
}

/** A wallet screen: balance, and the wine prepaid card (chip, tap, network mark) with the next card peeking in. */
function RfidVisual() {
  return (
    <div className="relative w-[7rem] overflow-hidden rounded-xl border border-border bg-white px-2 pb-2.5 pt-2 shadow-md shadow-primary/10">
      <div className="flex items-start justify-between">
        <div className="leading-tight">
          <p className="text-[6px] font-medium text-muted-foreground">RFID Balance</p>
          <p className="text-[11px] font-extrabold">₹450.00</p>
        </div>
        <Wallet size={9} className="mt-0.5 text-foreground/70" />
      </div>

      <div className="relative mt-1.5 -mr-6 flex gap-1.5">
        <div className="relative h-[3.1rem] w-[6rem] shrink-0 overflow-hidden rounded-md bg-gradient-to-br from-primary to-[#c0396b] p-1.5 text-white shadow-sm">
          <div className="absolute -right-4 top-0 size-12 rounded-full bg-white/10" />
          <div className="relative flex items-start justify-between">
            <span className="grid h-2.5 w-3.5 grid-cols-2 gap-px rounded-[2px] bg-white/70 p-px">
              <i className="bg-primary/30" />
              <i className="bg-primary/30" />
            </span>
            <Wifi size={8} className="rotate-90 text-white/80" />
          </div>
          <div className="absolute inset-x-1.5 bottom-1 flex items-end justify-between">
            <span className="text-[6px] font-medium text-white/85">Tap-to-pay</span>
            <span className="relative flex h-2.5 w-4">
              <span className="absolute left-0 size-2.5 rounded-full bg-[#eb001b]" />
              <span className="absolute left-1.5 size-2.5 rounded-full bg-[#f79e1b]/90" />
            </span>
          </div>
        </div>
        <div className="h-[3.1rem] w-3 shrink-0 rounded-md bg-[#f2a65a]" />
      </div>
    </div>
  )
}

// A 25x25 (QR version 2) lookalike: real finder eyes, timing lines, an alignment
// square and seeded pseudo-random data modules. Decorative only - it does not encode anything.
const QR_N = 25
function buildQr(): boolean[][] {
  const g: boolean[][] = Array.from({ length: QR_N }, () => Array(QR_N).fill(false))
  const reserved: boolean[][] = Array.from({ length: QR_N }, () => Array(QR_N).fill(false))
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r
        const cc = c0 + c
        if (rr < 0 || cc < 0 || rr >= QR_N || cc >= QR_N) continue
        reserved[rr][cc] = true
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3))
        g[rr][cc] = r >= 0 && r <= 6 && c >= 0 && c <= 6 && ring !== 2
      }
  }
  finder(0, 0)
  finder(0, QR_N - 7)
  finder(QR_N - 7, 0)
  // alignment pattern, bottom-right
  for (let r = -2; r <= 2; r++)
    for (let c = -2; c <= 2; c++) {
      const rr = 18 + r
      const cc = 18 + c
      reserved[rr][cc] = true
      const ring = Math.max(Math.abs(r), Math.abs(c))
      g[rr][cc] = ring !== 1
    }
  // timing lines
  for (let i = 8; i < QR_N - 8; i++) {
    reserved[6][i] = reserved[i][6] = true
    g[6][i] = g[i][6] = i % 2 === 0
  }
  // seeded data modules
  let x = 1234567
  for (let r = 0; r < QR_N; r++)
    for (let c = 0; c < QR_N; c++) {
      x = (x * 1103515245 + 12345) & 0x7fffffff
      if (!reserved[r][c]) g[r][c] = (x >> 16) % 100 < 48
    }
  return g
}
const QR_GRID = buildQr()

/** An acrylic table-stand: "Scan to Order" header, QR inside pink corner brackets, thick acrylic edge and the stand's base lip. */
function QrVisual() {
  const corner = 'absolute size-3.5 border-primary/35!'
  return (
    <div className="relative pb-2 pr-2" style={{ transform: 'perspective(420px) rotateY(-7deg)' }}>
      {/* base lip, running out past the right edge of the card */}
      <div className="absolute bottom-0 left-2 right-0 h-3 rounded-br-lg rounded-tr-sm bg-gradient-to-b from-border-strong/80 to-border shadow-sm" />
      {/* the acrylic card: soft grey edge on the lower/right sides gives it thickness */}
      <div className="relative rounded-xl border border-border border-b-[3px] border-r-[3px] border-b-border-strong! border-r-border-strong! bg-white px-2.5 pb-3 pt-2.5 shadow-lg shadow-primary/10">
        <p className="text-center text-[9px] font-extrabold tracking-tight">Scan to Order</p>
        <div className="relative mt-2 p-2">
          <span className={cn(corner, 'left-0 top-0 rounded-tl-lg border-l-[1.5px] border-t-[1.5px]')} />
          <span className={cn(corner, 'right-0 top-0 rounded-tr-lg border-r-[1.5px] border-t-[1.5px]')} />
          <span className={cn(corner, 'bottom-0 left-0 rounded-bl-lg border-b-[1.5px] border-l-[1.5px]')} />
          <span className={cn(corner, 'bottom-0 right-0 rounded-br-lg border-b-[1.5px] border-r-[1.5px]')} />
          <svg viewBox={`-1 -1 ${QR_N + 2} ${QR_N + 2}`} className="size-16" shapeRendering="crispEdges" role="img" aria-label="Sample QR code">
            <rect x="-1" y="-1" width={QR_N + 2} height={QR_N + 2} fill="#fff" />
            {QR_GRID.flatMap((row, r) =>
              row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#1c0a17" /> : null)),
            )}
          </svg>
        </div>
      </div>
    </div>
  )
}

function Player({ tone }: { tone: string }) {
  return (
    <div className="flex items-center gap-1">
      <span className="relative size-2.5 shrink-0 overflow-hidden rounded-full" style={{ background: tone }}>
        <span className="absolute left-1/2 top-[18%] size-1 -translate-x-1/2 rounded-full bg-white/70" />
        <span className="absolute -bottom-0.5 left-1/2 h-1.5 w-2 -translate-x-1/2 rounded-full bg-white/60" />
      </span>
      <span className="text-[6.5px] font-semibold leading-none">Player</span>
    </div>
  )
}

function MatchBox({ tones }: { tones: [string, string] }) {
  return (
    <div className="w-[3.1rem] space-y-1 rounded-md border border-border bg-white px-1.5 py-1.5">
      <Player tone={tones[0]} />
      <Player tone={tones[1]} />
    </div>
  )
}

/** "Round 1 -> Winner": two first-round matches feeding one final box through a bracket connector. */
function TournamentVisual() {
  return (
    <div className={cn(miniCard, 'w-[9.5rem] px-2.5 pb-2.5 pt-2')}>
      <p className="text-[8px] font-extrabold tracking-tight">Round 1 → Winner</p>
      <div className="mt-2 flex items-center">
        <div className="space-y-1.5">
          <MatchBox tones={['#3d3d56', '#b98a56']} />
          <MatchBox tones={['#5a5a78', '#9a6a52']} />
        </div>
        <svg viewBox="0 0 12 44" preserveAspectRatio="none" className="h-[4.1rem] w-3 shrink-0" fill="none" aria-hidden>
          <path d="M0 10H6V34H0M6 22H12" stroke="#d9cfd3" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <MatchBox tones={['#3d3d56', '#c98a5f']} />
      </div>
    </div>
  )
}

function OwnerVisual() {
  return (
    <div className="space-y-1.5">
      {['Auth OTP', 'Void Lock'].map((l) => (
        <div key={l} className={cn(miniCard, 'flex w-28 items-center justify-between gap-2 px-2.5 py-1.5 text-[10px] font-bold shadow-sm')}>
          {l}
          <span className="rounded bg-success-bg px-1.5 py-0.5 text-[9px] font-extrabold text-success">ON</span>
        </div>
      ))}
    </div>
  )
}

/** The WhatsApp brand mark (lucide has no brand icons). */
function WhatsAppIcon({ size = 9 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#25D366" aria-hidden className="shrink-0">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  )
}

/** The top of a phone (dark bezel, notch, status icons) showing the customer portal, cropped at the bottom. */
function PortalVisual() {
  const rows: { icon: React.ReactNode; label: string }[] = [
    { icon: <CalendarDays size={9} className="shrink-0 text-primary" />, label: 'Rebook Court 3' },
    { icon: <Wallet size={9} className="shrink-0 text-foreground/70" />, label: 'Wallet: ₹590' },
    { icon: <WhatsAppIcon />, label: 'WhatsApp invoice' },
  ]
  return (
    <div className="relative w-[8.25rem] overflow-hidden rounded-t-[1.7rem] border-x-[5px] border-t-[5px] border-solid border-black! bg-white px-2 pb-1 pt-4 shadow-lg shadow-primary/10">
      <div className="absolute left-1/2 top-0 h-2.5 w-14 -translate-x-1/2 rounded-b-xl bg-black" />
      <div className="absolute right-2.5 top-1 flex items-center gap-0.5">
        <span className="h-1 w-2 rounded-[1px] bg-black" />
        <span className="h-1 w-1.5 rounded-[1px] bg-black/60" />
      </div>
      <p className="mt-1.5 text-center text-[9px] font-extrabold tracking-tight">Customer Portal</p>
      <div className="mt-2 space-y-1.5">
        {rows.map(({ icon, label }) => (
          <div key={label} className="flex items-center gap-1.5 rounded-lg border border-border bg-white px-1.5 py-1.5 shadow-sm">
            {icon}
            <span className="truncate text-[7.5px] font-semibold">{label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** P&L summary: branch filter pill, revenue and expenses, and paired revenue/expense bars. */
function PnlVisual() {
  const bars: [number, number][] = [[32, 48], [70, 40], [100, 58]]
  return (
    <div className={cn(miniCard, 'w-[12.5rem] px-3 pb-3 pt-2.5')}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-extrabold tracking-tight">P&amp;L Summary</p>
        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-1.5 py-0.5 text-[7px] font-bold shadow-sm">
          <MapPin size={7} className="text-primary" />
          All 4 Branches
          <ChevronDown size={7} className="text-muted-foreground" />
        </span>
      </div>
      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div className="flex gap-3">
          <div className="leading-tight">
            <p className="text-[7px] text-muted-foreground">Revenue</p>
            <p className="text-[13px] font-extrabold tracking-tight">₹5.85K</p>
          </div>
          <div className="leading-tight">
            <p className="text-[7px] text-muted-foreground">Expenses</p>
            <p className="text-[13px] font-extrabold tracking-tight text-[#c0396b]">₹2.97K</p>
          </div>
        </div>
        <div className="flex h-8 items-end gap-1.5">
          {bars.map(([rev, exp]) => (
            <div key={rev} className="flex h-full items-end gap-px">
              <span className="w-1.5 rounded-t-[2px] bg-primary" style={{ height: `${rev}%` }} />
              <span className="w-1.5 rounded-t-[2px] bg-[#e3a3b5]" style={{ height: `${exp}%` }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

type Item = {
  icon: LucideIcon
  kicker: string
  title: string
  description: string
  /** One-line "how it behaves" note at the foot of the card. */
  note: string
  visual: React.ReactNode
  /** Tailwind column span on the 12-col desktop grid. */
  span: string
  /** Wide cards put the text left and the visual right; small cards stack. */
  wide?: boolean
  /** Extra classes for the visual's wrapper (e.g. a slight tilt). */
  visualClass?: string
}

const ITEMS: Item[] = [
  {
    icon: Cpu,
    kicker: 'IoT & Control',
    title: 'Hardware automation',
    description: 'Trigger console locks, court lighting relays, and power grids directly from booking schedules.',
    note: 'Fires automatically when POS marks slot paid',
    visual: <HardwareVisual />,
    span: 'lg:col-span-6',
    wide: true,
  },
  {
    icon: Timer,
    kicker: 'Revenue',
    title: 'Happy hours',
    description: 'Auto-apply dynamic off-peak pricing rules live at checkout.',
    note: 'Applies rule automatically at billing',
    visual: <HappyHourVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: Award,
    kicker: 'Revenue',
    title: 'Memberships',
    description: 'Sell combo passes, recurring plans, and tiered loyalty perks.',
    note: 'Syncs perks instantly on OTP check-in',
    visual: <MembershipVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: Wallet,
    kicker: 'Guest Flow',
    title: 'RFID wallets',
    description: 'Tap-and-play prepaid balances on bands across play & F&B.',
    note: 'Deducts stations & snacks in one tap',
    visual: <RfidVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: QrCode,
    kicker: 'Guest Flow',
    title: 'QR self-serve',
    description: 'Guests scan to order food, sign waivers, or check in at seats.',
    note: 'Routes seat orders direct to KDS',
    visual: <QrVisual />,
    span: 'lg:col-span-3',
    visualClass: 'scale-[0.72]',
  },
  {
    icon: Trophy,
    kicker: 'Guest Flow',
    title: 'Tournaments',
    description: 'Automated brackets, match scores & master group folios.',
    note: 'Advances match brackets on score lock',
    visual: <TournamentVisual />,
    span: 'lg:col-span-3',
    visualClass: 'scale-[0.8]',
  },
  {
    icon: ShieldCheck,
    kicker: 'Security',
    title: 'Owner controls',
    description: 'OTP locks for voids, shift cash audits & override logs.',
    note: 'Enforces manager OTP on void & comps',
    visual: <OwnerVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: Smartphone,
    kicker: 'Guest Flow',
    title: 'Customer portal',
    description: 'Let players rebook slots, view wallet balance & grab WhatsApp invoices without any app install.',
    note: 'Opens OTP self-service straight from WhatsApp bill',
    visual: <PortalVisual />,
    span: 'lg:col-span-6',
    wide: true,
  },
  {
    icon: GitBranch,
    kicker: 'Scale',
    title: 'Multi-branch P&L',
    description: 'Consolidated financial performance & real-time sync across every venue location.',
    note: 'Updates branch P&L live as invoices close',
    visual: <PnlVisual />,
    span: 'lg:col-span-6',
    wide: true,
  },
]

export function BentoGrid() {
  return (
    <section id="more-details" className="relative overflow-hidden border-t border-border-strong/60 bg-muted py-20 sm:py-28">
      <div className="mk-blob pointer-events-none absolute -left-24 top-0 size-[26rem] rounded-full bg-primary/10 blur-3xl" />
      <div className="mk-blob pointer-events-none absolute -right-28 bottom-10 size-[24rem] rounded-full bg-[#e3b565]/15 blur-3xl" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
        <SectionHeading
          eyebrow="And so much more"
          title={
            <>
              Every detail, <span className="mk-gradient-text">already thought through.</span>
            </>
          }
          subtitle="The small things that make a venue run smoothly are built in, not bolted on."
        />

        <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
          {ITEMS.map(({ icon: Icon, kicker, title, description, note, visual, span, wide, visualClass }, i) => (
            <Reveal key={title} delay={(i % 4) * 80} className={cn(span, wide && 'sm:col-span-2')}>
              <div className="group relative h-full overflow-hidden rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-md shadow-primary/5 transition duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-xl hover:shadow-primary/10">
                <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-primary/10 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100" />
                {wide ? (
                  <div className="relative flex h-full items-center justify-between gap-4">
                    <div className="flex h-full min-w-0 max-w-[15rem] flex-col justify-between">
                      <div>
                        <IconTile icon={Icon} />
                        <p className="mt-3 text-[10px] font-extrabold uppercase tracking-widest text-primary">{kicker}</p>
                        <h3 className="mt-1 text-[15px] font-bold tracking-tight">{title}</h3>
                        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
                      </div>
                      <p className="mt-3 border-t border-border-strong/70 pt-2.5 text-[10.5px] font-medium text-muted-foreground">{note}</p>
                    </div>
                    <div className="shrink-0 self-center">{visual}</div>
                  </div>
                ) : (
                  <div className="relative flex h-full flex-col">
                    {/* The visual floats in the top-right corner, out of the flow, so the card is only as tall as its text. */}
                    <div className={cn('absolute right-0 top-0 origin-top-right', visualClass)}>{visual}</div>
                    {/* Reserves the picture's height so the text always starts below it, never under it. */}
                    <div className="min-h-[4.5rem]">
                      <IconTile icon={Icon} />
                    </div>
                    <p className="mt-5 text-[10px] font-extrabold uppercase tracking-widest text-primary">{kicker}</p>
                    <h3 className="mt-1 text-[15px] font-bold tracking-tight">{title}</h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
                    <p className="mt-auto border-t border-border-strong/70 pt-2.5 text-[10.5px] font-medium text-muted-foreground">{note}</p>
                  </div>
                )}
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="inline-flex size-10 items-center justify-center rounded-xl bg-accent text-primary transition duration-300 group-hover:scale-110 group-hover:bg-primary group-hover:text-primary-foreground">
      <Icon size={18} />
    </span>
  )
}
