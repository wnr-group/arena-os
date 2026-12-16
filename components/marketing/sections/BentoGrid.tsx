import {
  Award,
  BarChart3,
  CalendarClock,
  Cpu,
  Lightbulb,
  Lock,
  QrCode,
  ShieldCheck,
  Timer,
  Trophy,
  Wallet,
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

function HardwareVisual() {
  return (
    <div className={cn(miniCard, 'w-44 space-y-2.5 p-3')}>
      <div className="flex items-center gap-2">
        <Lock size={13} className="text-muted-foreground" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-[11px] font-bold">Console Lock</p>
          <p className="text-[9px] text-muted-foreground">Toggle</p>
        </div>
        <Switch />
      </div>
      <div className="h-px bg-border" />
      <div className="flex items-center gap-2">
        <Lightbulb size={13} className="text-primary" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-[11px] font-bold">Lighting Relay 1</p>
          <p className="text-[9px] text-muted-foreground">Active</p>
        </div>
        <Switch on />
      </div>
    </div>
  )
}

function HappyHourVisual() {
  return (
    <div className={cn(miniCard, 'flex items-center gap-2 px-2.5 py-2')}>
      <Timer size={14} className="text-primary" />
      <div className="leading-tight">
        <p className="text-[8px] uppercase tracking-wide text-muted-foreground">Active</p>
        <p className="text-[11px] font-bold">Happy Hour</p>
      </div>
      <span className="rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-extrabold text-primary-foreground">-20%</span>
    </div>
  )
}

function MembershipVisual() {
  return (
    <div className="relative h-[4.25rem] w-28 overflow-hidden rounded-lg bg-gradient-to-br from-[#f3dba0] via-[#e3b565] to-[#b98a3a] p-2 shadow-md shadow-[#b98a3a]/30">
      <div className="absolute -right-4 -top-4 size-14 rounded-full bg-white/25 blur-md" />
      <p className="relative text-[10px] font-extrabold tracking-widest text-[#5a3d0e]">VIP</p>
      <div className="relative mt-5 h-1 w-14 rounded-full bg-[#5a3d0e]/30" />
    </div>
  )
}

function RfidVisual() {
  return (
    <div className="relative h-[4.5rem] w-28 overflow-hidden rounded-lg bg-gradient-to-br from-primary to-[#c0396b] p-2 text-white shadow-md shadow-primary/30">
      <div className="absolute -bottom-5 -right-5 size-16 rounded-full bg-white/15" />
      <p className="relative text-[8px] uppercase tracking-wide text-white/70">Balance</p>
      <p className="relative text-sm font-extrabold">₹450.00</p>
      <div className="relative mt-2 h-1 w-12 rounded-full bg-white/40" />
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
  const corner = 'absolute size-3.5 border-primary/35'
  return (
    <div className="relative pb-2 pr-2" style={{ transform: 'perspective(420px) rotateY(-7deg)' }}>
      {/* base lip, running out past the right edge of the card */}
      <div className="absolute bottom-0 left-2 right-0 h-3 rounded-br-lg rounded-tr-sm bg-gradient-to-b from-border-strong/80 to-border shadow-sm" />
      {/* the acrylic card: soft grey edge on the lower/right sides gives it thickness */}
      <div className="relative rounded-xl border border-border border-b-[3px] border-r-[3px] border-b-border-strong border-r-border-strong bg-white px-2.5 pb-3 pt-2.5 shadow-lg shadow-primary/10">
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

function TournamentVisual() {
  const rows = ['Player 1', 'Player 2', 'Player 3']
  return (
    <div className={cn(miniCard, 'w-28 p-2')}>
      <div className="flex justify-between text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">
        <span>Round 1</span>
        <span>Winner</span>
      </div>
      <div className="mt-1.5 space-y-1">
        {rows.map((r, i) => (
          <div key={r} className="flex items-center gap-1">
            <span className={cn('h-2.5 flex-1 rounded-sm', i === 0 ? 'bg-primary/80' : 'bg-accent')} />
            {i === 0 && <span className="h-px w-3 bg-primary/60" />}
          </div>
        ))}
      </div>
    </div>
  )
}

function OwnerVisual() {
  return (
    <div className={cn(miniCard, 'w-24 space-y-2 p-2.5')}>
      {['Auth', 'Lock'].map((l) => (
        <div key={l} className="flex items-center justify-between gap-2 text-[10px] font-semibold">
          {l}
          <Switch on />
        </div>
      ))}
    </div>
  )
}

function PortalVisual() {
  return (
    <div className="w-28 overflow-hidden rounded-t-2xl border border-b-0 border-border-strong bg-card px-2 pt-2 shadow-md shadow-primary/10">
      <div className="mx-auto mb-1.5 h-1 w-8 rounded-full bg-border-strong" />
      <p className="text-[9px] font-bold">Customer Portal</p>
      <div className="mt-1.5 space-y-1.5 pb-2">
        {[70, 90, 55].map((w) => (
          <div key={w} className="flex items-center gap-1">
            <span className="size-3 rounded-sm bg-accent" />
            <span className="h-1.5 rounded-full bg-border" style={{ width: `${w}%` }} />
          </div>
        ))}
        <span className="mt-1 block rounded-md bg-primary py-1 text-center text-[8px] font-bold text-primary-foreground">Rebook</span>
      </div>
    </div>
  )
}

function PnlVisual() {
  return (
    <div className={cn(miniCard, 'w-40 p-2.5')}>
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold">P&amp;L Summary</p>
        <span className="rounded bg-accent px-1 text-[8px] font-semibold text-accent-foreground">All branches</span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="leading-tight">
          <p className="text-[8px] text-muted-foreground">Net profit</p>
          <p className="text-sm font-extrabold">₹5.5L</p>
        </div>
        <div className="flex h-9 items-end gap-1">
          {[40, 62, 48, 80, 100].map((h, i) => (
            <span key={i} className={cn('w-2 rounded-t-sm', i === 4 ? 'bg-primary' : 'bg-primary/30')} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
    </div>
  )
}

type Item = {
  icon: LucideIcon
  title: string
  description: string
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
    title: 'Hardware automation',
    description: 'Auto-lock consoles and control smart lighting relays without proprietary hardware.',
    visual: <HardwareVisual />,
    span: 'lg:col-span-6',
    wide: true,
  },
  {
    icon: Timer,
    title: 'Happy hours',
    description: 'Dynamic pricing and time-based discounts applied live at checkout.',
    visual: <HappyHourVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: Award,
    title: 'Memberships',
    description: 'Sell combo passes, recurring plans, and loyalty points.',
    visual: <MembershipVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: Wallet,
    title: 'RFID wallets',
    description: 'Tap-to-pay prepaid wallets with merged play and F&B tabs.',
    visual: <RfidVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: QrCode,
    title: 'QR self-serve',
    description: 'Guests scan to order food, sign waivers, or check in.',
    visual: <QrVisual />,
    span: 'lg:col-span-3',
    visualClass: 'scale-[0.72]',
  },
  {
    icon: Trophy,
    title: 'Tournaments',
    description: 'Automated brackets and master folios for groups and parties.',
    visual: <TournamentVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: ShieldCheck,
    title: 'Owner controls',
    description: 'OTP locks for voids, shift cash audits, and offline billing.',
    visual: <OwnerVisual />,
    span: 'lg:col-span-3',
  },
  {
    icon: CalendarClock,
    title: 'Customer portal',
    description: 'App-free phone OTP login to rebook, check wallets, and get WhatsApp invoices.',
    visual: <PortalVisual />,
    span: 'lg:col-span-6',
    wide: true,
  },
  {
    icon: BarChart3,
    title: 'Multi-branch P&L',
    description: 'Live sync across locations with real-time inventory, expenses, and analytics.',
    visual: <PnlVisual />,
    span: 'lg:col-span-6',
    wide: true,
  },
]

export function BentoGrid() {
  return (
    <section className="relative overflow-hidden bg-background py-20 sm:py-28">
      <div className="mk-blob pointer-events-none absolute -left-24 top-0 size-[26rem] rounded-full bg-primary/10 blur-3xl" />
      <div className="mk-blob pointer-events-none absolute -right-28 bottom-10 size-[24rem] rounded-full bg-[#e3b565]/15 blur-3xl" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
        <SectionHeading
          eyebrow="And so much more"
          title="Every detail, already thought through."
          subtitle="The small things that make a venue run smoothly are built in, not bolted on."
        />

        <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
          {ITEMS.map(({ icon: Icon, title, description, visual, span, wide, visualClass }, i) => (
            <Reveal key={title} delay={(i % 4) * 80} className={cn(span, wide && 'sm:col-span-2')}>
              <div className="group relative h-full overflow-hidden rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-md shadow-primary/5 transition duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-xl hover:shadow-primary/10">
                <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-primary/10 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100" />
                {wide ? (
                  <div className="relative flex h-full items-center justify-between gap-4">
                    <div className="min-w-0 max-w-[15rem]">
                      <IconTile icon={Icon} />
                      <h3 className="mt-4 text-[15px] font-bold tracking-tight">{title}</h3>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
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
                    <h3 className="mt-5 text-[15px] font-bold tracking-tight">{title}</h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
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
