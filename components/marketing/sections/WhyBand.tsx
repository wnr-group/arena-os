import { CalendarCheck, Check, Cpu, CreditCard, Layers, Rocket, AlertTriangle, Users, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { Reveal } from '../ui/Reveal'
import { CountUp } from '../ui/CountUp'
import { SectionHeading } from '../ui/SectionHeading'

type Verdict = 'warn' | 'bad'
type Cell = { verdict: Verdict; text: string }

const ROWS: { icon: LucideIcon; label: string; sub?: string; arena: string; generic: Cell; manual: Cell }[] = [
  {
    icon: CalendarCheck,
    label: 'Double-Booking Prevention',
    arena: 'Native multi-vertical collision lock across all channels',
    generic: { verdict: 'warn', text: 'Requires manual checks; vulnerable to screen delays' },
    manual: { verdict: 'bad', text: 'Frequent verbal mix-ups & paper schedule errors' },
  },
  {
    icon: Layers,
    label: 'Multi-Vertical Operations',
    sub: 'Play + F&B + Rentals',
    arena: 'Single unified bill: courts, F&B, KOT, and gear rentals',
    generic: { verdict: 'warn', text: 'Fragmented systems; POS and bookings don’t talk' },
    manual: { verdict: 'bad', text: 'Disconnected notebooks & scattered cash registers' },
  },
  {
    icon: Cpu,
    label: 'Hardware & IoT Automation',
    arena: 'Automated console screenlocks & smart lighting relays',
    generic: { verdict: 'bad', text: 'No hardware, console, or smart lighting integration' },
    manual: { verdict: 'bad', text: 'Staff must manually turn on lights, timers & consoles' },
  },
  {
    icon: Rocket,
    label: 'Setup & Onboarding Time',
    arena: 'Live in minutes with tailored, ready-to-use setups',
    generic: { verdict: 'warn', text: 'Weeks of custom development & complicated config' },
    manual: { verdict: 'bad', text: 'Days spent building templates and training staff' },
  },
  {
    icon: CreditCard,
    label: 'Billing & Split Payments',
    arena: 'GST invoicing, KDS routing, thermal printing & split-tender',
    generic: { verdict: 'warn', text: 'Basic retail checkout; no venue-specific split options' },
    manual: { verdict: 'bad', text: 'Manual cash logs, calculator errors & split disputes' },
  },
  {
    icon: Users,
    label: 'Guest Experience & Portal',
    arena: 'App-free OTP login, digital waivers & automated loyalty',
    generic: { verdict: 'warn', text: 'Requires external apps, custom portals, or manual logins' },
    manual: { verdict: 'bad', text: 'Paper liability waivers & manual check-in queues' },
  },
]

const STATS: { to: number; suffix?: string; label: string }[] = [
  { to: 6, label: 'Industry setups' },
  { to: 6, label: 'Staff roles & permissions' },
  { to: 0, label: 'Double bookings, by design' },
  { to: 24, suffix: '/7', label: 'Online booking' },
]

function VerdictMark({ verdict }: { verdict: Verdict }) {
  return verdict === 'warn' ? (
    <AlertTriangle size={16} className="shrink-0 text-amber-400" />
  ) : (
    <X size={16} strokeWidth={3} className="shrink-0 text-rose-500" />
  )
}

/** Header cell for the two competitor columns. */
function ColumnHead({ title, sub, col }: { title: string; sub: string; col: string }) {
  return (
    <div className={cn('row-start-1 flex flex-col items-center justify-center px-4 py-5 text-center', col)}>
      <p className="text-[13px] font-extrabold uppercase tracking-wide text-white">{title}</p>
      <p className="mt-0.5 text-[11px] text-white/50">{sub}</p>
    </div>
  )
}

/** The page's one dark section: a head-to-head comparison, then the headline numbers. */
export function WhyBand() {
  return (
    <section className="mk-dark relative overflow-hidden py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <SectionHeading
          invert
          eyebrow="Why Arena OS"
          title="Built on a foundation you can trust."
          subtitle="One platform. Seamless operations. Zero compromises."
        />

        <Reveal delay={120}>
          <div className="mt-8 overflow-x-auto pb-4 pt-10">
            <div className="relative min-w-[62rem] rounded-2xl border border-white/10 bg-white/[0.03]">
              <div className="grid grid-cols-[1.15fr_1.75fr_1.45fr_1.45fr]">
                {/* Arena OS column: a glowing panel behind its cells, spanning header + every row. */}
                <div className="pointer-events-none relative z-0 col-start-2 row-span-7 row-start-1 -mb-2 -mt-4 rounded-2xl border-2 border-[#e3b565]/70 bg-gradient-to-b from-[#4b2a86]/55 via-[#3a1f66]/50 to-[#6a2a5c]/45 shadow-[0_0_70px_-12px_rgba(168,85,247,0.55)] ring-1 ring-purple-400/40">
                  <span className="absolute left-1/2 top-0 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#f3dba0] via-[#e3b565] to-[#d09a3e] px-3.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#3a1a05] shadow-lg shadow-[#e3b565]/30">
                    <span className="flex size-3.5 items-center justify-center rounded-full bg-purple-600 text-white">
                      <Check size={9} strokeWidth={4} />
                    </span>
                    All-in-one venue OS
                  </span>
                </div>

                {/* header row */}
                <div className="relative z-10 col-start-1 row-start-1 flex items-center px-5 py-5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/55">Feature / Capability</p>
                </div>
                <div className="relative z-10 col-start-2 row-start-1 flex flex-col items-center justify-center px-4 py-5 text-center">
                  <p className="text-[13px] font-extrabold uppercase tracking-wide text-white">Arena OS</p>
                  <p className="mt-0.5 text-[11px] text-white/55">Native Venue OS</p>
                </div>
                <ColumnHead title="Generic Software" sub="Generic POS / General CRM" col="relative z-10 col-start-3" />
                <ColumnHead title="Manual Entry" sub="Manual & Excel" col="relative z-10 col-start-4 border-l border-white/10" />

                {/* body rows */}
                {ROWS.map(({ icon: Icon, label, sub, arena, generic, manual }, i) => {
                  const stripe = i % 2 === 0 ? 'bg-black/25' : 'bg-white/[0.03]'
                  return (
                    <div key={label} className="contents">
                      <div className={cn('relative z-10 col-start-1 flex items-center gap-3 border-t border-white/10 px-5 py-4', stripe)} style={{ gridRowStart: i + 2 }}>
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#e3b565]/10 text-[#e3b565] ring-1 ring-[#e3b565]/25">
                          <Icon size={16} />
                        </span>
                        <div className="min-w-0 leading-tight">
                          <p className="text-[13px] font-bold text-white">{label}</p>
                          {sub && <p className="mt-0.5 text-[11px] text-white/45">{sub}</p>}
                        </div>
                      </div>
                      <div className="relative z-10 col-start-2 flex items-center gap-3 border-t border-white/10 px-5 py-4" style={{ gridRowStart: i + 2 }}>
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#f3dba0] to-[#d9ae55] text-[#3a1a05] shadow shadow-[#e3b565]/30">
                          <Check size={12} strokeWidth={3.5} />
                        </span>
                        <p className="text-[13px] font-medium text-white">{arena}</p>
                      </div>
                      <div className={cn('relative z-10 col-start-3 flex items-center gap-3 border-t border-white/10 px-5 py-4', stripe)} style={{ gridRowStart: i + 2 }}>
                        <VerdictMark verdict={generic.verdict} />
                        <p className="text-[13px] text-white/75">{generic.text}</p>
                      </div>
                      <div className={cn('relative z-10 col-start-4 flex items-center gap-3 border-l border-t border-white/10 px-5 py-4', stripe)} style={{ gridRowStart: i + 2 }}>
                        <VerdictMark verdict={manual.verdict} />
                        <p className="text-[13px] text-white/75">{manual.text}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </Reveal>

        <div className="mt-16 grid grid-cols-2 gap-y-10 border-t border-white/10 pt-12 lg:grid-cols-4">
          {STATS.map((s, i) => (
            <Reveal key={s.label} delay={i * 100} className="text-center">
              <p className="text-5xl font-extrabold tracking-tight sm:text-6xl">
                <span className="bg-gradient-to-b from-white to-[color:var(--mk-gold)] bg-clip-text text-transparent">
                  <CountUp to={s.to} suffix={s.suffix} />
                </span>
              </p>
              <p className="mt-2 text-sm text-white/60">{s.label}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
