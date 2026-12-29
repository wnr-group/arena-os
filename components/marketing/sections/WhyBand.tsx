import { CalendarCheck, Check, Cpu, CreditCard, Layers, Rocket, AlertTriangle, Users, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { Reveal } from '../ui/Reveal'
import { CountUp } from '../ui/CountUp'
import { SectionHeading } from '../ui/SectionHeading'

type Verdict = 'warn' | 'bad'
type Cell = { verdict: Verdict; text: string }

const ROWS: { icon: LucideIcon; label: string; arena: string; arenaSub: string; generic: Cell; manual: Cell }[] = [
  {
    icon: CalendarCheck,
    label: 'Double-Booking Prevention',
    arena: 'Zero Overlaps (DB Lock)',
    arenaSub: 'Syncs web & walk-in slots live',
    generic: { verdict: 'warn', text: 'Manual screen checks' },
    manual: { verdict: 'bad', text: 'Verbal & diary mix-ups' },
  },
  {
    icon: Layers,
    label: 'Play + F&B + Gear Billing',
    arena: '1 Unified Guest Folio',
    arenaSub: 'Courts, KOT food & rentals merged',
    generic: { verdict: 'warn', text: '2+ disconnected apps' },
    manual: { verdict: 'bad', text: 'Scattered cash registers' },
  },
  {
    icon: Cpu,
    label: 'Hardware & Light Control',
    arena: 'Auto-Lock at Session End',
    arenaSub: 'Console screens & floodlight relays',
    generic: { verdict: 'bad', text: 'No relay support' },
    manual: { verdict: 'bad', text: 'Manual switches & disputes' },
  },
  {
    icon: Rocket,
    label: 'Setup & Onboarding',
    arena: 'Live in 15 Minutes',
    arenaSub: 'Ready templates per venue type',
    generic: { verdict: 'warn', text: 'Weeks of custom config' },
    manual: { verdict: 'bad', text: 'Sheets built from scratch' },
  },
  {
    icon: CreditCard,
    label: 'Payments & GST Invoicing',
    arena: 'GST + Split UPI + KOT',
    arenaSub: '50% deposits, wallets & thermal print',
    generic: { verdict: 'warn', text: 'Basic retail checkout' },
    manual: { verdict: 'bad', text: 'Calculator errors & logs' },
  },
  {
    icon: Users,
    label: 'Guest Portal & Check-In',
    arena: 'App-Free OTP & QR',
    arenaSub: 'Digital waivers & WhatsApp bills',
    generic: { verdict: 'warn', text: 'External portal / login' },
    manual: { verdict: 'bad', text: 'Paper waivers & queues' },
  },
]

const STATS: { to: number; prefix?: string; suffix?: string; label: string }[] = [
  { to: 5, label: 'Venue verticals supported' },
  { to: 0, label: 'Double bookings, by design' },
  { to: 15, prefix: '<', suffix: 'm', label: 'Setup with ready templates' },
  { to: 24, suffix: '/7', label: 'Self-serve online booking' },
]

function VerdictMark({ verdict }: { verdict: Verdict }) {
  return verdict === 'warn' ? (
    <AlertTriangle size={16} className="shrink-0 text-amber-500" />
  ) : (
    <X size={16} strokeWidth={3} className="shrink-0 text-rose-500" />
  )
}

/** Header cell for the two competitor columns. */
function ColumnHead({ title, sub, col }: { title: string; sub: string; col: string }) {
  return (
    <div className={cn('row-start-1 flex flex-col items-center justify-center px-4 py-5 text-center', col)}>
      <p className="text-[13px] font-extrabold uppercase tracking-wide text-foreground">{title}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>
    </div>
  )
}

/** A light head-to-head comparison, then the headline numbers. */
export function WhyBand() {
  return (
    <section className="relative overflow-hidden border-y border-border bg-gradient-to-b from-[#fdf1f4] via-white to-[#fff7e8] py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <SectionHeading
          eyebrow="Why Arena OS"
          title={
            <>
              Built on a <span className="mk-gradient-text">foundation you can trust.</span>
            </>
          }
          subtitle="One platform · Seamless operations · Zero compromises"
        />

        <Reveal delay={120}>
          <div className="mt-8 overflow-x-auto pb-4 pt-10">
            <div className="relative min-w-[62rem] rounded-2xl border border-border-strong bg-white shadow-sm">
              <div className="grid grid-cols-[1.15fr_1.75fr_1.45fr_1.45fr]">
                {/* Arena OS column: a glowing panel behind its cells, spanning header + every row. */}
                <div className="pointer-events-none relative z-0 col-start-2 row-span-7 row-start-1 -mb-2 -mt-4 rounded-2xl border-2 border-[#e3b565] bg-gradient-to-b from-[#fceef1] via-[#fdf5f7] to-[#fff4de] shadow-[0_24px_60px_-24px_rgba(139,34,66,0.4)] ring-1 ring-primary/15">
                  <span className="absolute left-1/2 top-0 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#f3dba0] via-[#e3b565] to-[#d09a3e] px-3.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#3a1a05] shadow-lg shadow-[#e3b565]/30">
                    <span className="flex size-3.5 items-center justify-center rounded-full bg-primary text-foreground">
                      <Check size={9} strokeWidth={4} />
                    </span>
                    All-in-one venue OS
                  </span>
                </div>

                {/* header row */}
                <div className="relative z-10 col-start-1 row-start-1 flex items-center px-5 py-5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Operational Capability</p>
                </div>
                <div className="relative z-10 col-start-2 row-start-1 flex flex-col items-center justify-center px-4 py-5 text-center">
                  <p className="text-[13px] font-extrabold uppercase tracking-wide text-foreground">Arena OS</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Built for Multi-Venue Ops</p>
                </div>
                <ColumnHead title="Generic POS" sub="Retail / Restaurant Tools" col="relative z-10 col-start-3" />
                <ColumnHead title="Manual Entry" sub="Excel & Paper Registers" col="relative z-10 col-start-4 border-l border-border" />

                {/* body rows */}
                {ROWS.map(({ icon: Icon, label, arena, arenaSub, generic, manual }, i) => {
                  const stripe = i % 2 === 0 ? 'bg-[#faf7f7]' : 'bg-white'
                  return (
                    <div key={label} className="contents">
                      <div className={cn('relative z-10 col-start-1 flex items-center gap-3 border-t border-border px-5 py-4', stripe)} style={{ gridRowStart: i + 2 }}>
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#e3b565]/15 text-[#b07a22] ring-1 ring-[#e3b565]/40">
                          <Icon size={16} />
                        </span>
                        <div className="min-w-0 leading-tight">
                          <p className="text-[13px] font-bold text-foreground">{label}</p>
                        </div>
                      </div>
                      <div className="relative z-10 col-start-2 flex items-center gap-3 border-t border-border px-5 py-4" style={{ gridRowStart: i + 2 }}>
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#f3dba0] to-[#d9ae55] text-[#3a1a05] shadow shadow-[#e3b565]/30">
                          <Check size={12} strokeWidth={3.5} />
                        </span>
                        <div className="leading-tight">
                          <p className="text-[13px] font-bold text-foreground">{arena}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{arenaSub}</p>
                        </div>
                      </div>
                      <div className={cn('relative z-10 col-start-3 flex items-center gap-3 border-t border-border px-5 py-4', stripe)} style={{ gridRowStart: i + 2 }}>
                        <VerdictMark verdict={generic.verdict} />
                        <p className="text-[13px] text-muted-foreground">{generic.text}</p>
                      </div>
                      <div className={cn('relative z-10 col-start-4 flex items-center gap-3 border-l border-t border-border px-5 py-4', stripe)} style={{ gridRowStart: i + 2 }}>
                        <VerdictMark verdict={manual.verdict} />
                        <p className="text-[13px] text-muted-foreground">{manual.text}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </Reveal>

        <div className="mt-16 grid grid-cols-2 gap-y-10 border-t border-border pt-12 lg:grid-cols-4">
          {STATS.map((s, i) => (
            <Reveal key={s.label} delay={i * 100} className="text-center">
              <p className="text-5xl font-extrabold tracking-tight sm:text-6xl">
                <span className="bg-gradient-to-b from-primary to-[#d49a3a] bg-clip-text text-transparent">
                  {s.prefix}
                  <CountUp to={s.to} suffix={s.suffix} />
                </span>
              </p>
              <p className="mt-2 text-sm text-muted-foreground">{s.label}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
