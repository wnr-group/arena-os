'use client'

import { useEffect, useState } from 'react'
import {
  AlarmClock,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ChefHat,
  ClipboardList,
  Clock,
  CreditCard,
  Globe,
  LayoutTemplate,
  Receipt,
  Ticket,
  Timer,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { useBookDemo } from '../BookDemo'
import { Reveal } from '../ui/Reveal'
import { SectionHeading } from '../ui/SectionHeading'

type Sub = { icon: LucideIcon; label: string }

type Module = {
  icon: LucideIcon
  title: string
  /** Short name for the drawer's switcher. */
  short: string
  tagline: string
  subs: [Sub, Sub]
  subtitle: string
  workflow: string
  steps: [string, string, string]
  caps: string[]
  arenas: string
}

const MODULES: Module[] = [
  {
    icon: CalendarClock,
    title: 'Booking Management',
    short: 'Booking',
    tagline: 'Live timers & slot traffic',
    subs: [
      { icon: Timer, label: 'Walk-In Timer & POS' },
      { icon: CalendarCheck, label: 'Online Waitlists' },
    ],
    subtitle: 'Live session timers, floor setup, and zero-overlap slot traffic across every station.',
    workflow:
      'Walk-ins start on one click while online bookings reserve future slots automatically. Hardware auto-locks at session end and waitlist alerts notify the next group without manual chasing.',
    steps: ['1. Slot Lock', '2. Live Timer', '3. Auto Check-Out'],
    caps: [
      'Elapsed walk-in timers & calendar booking grid',
      'Database-level overlap prevention across web & counter',
      'Online waitlist queue with instant WhatsApp ping',
      'Retroactive booking edits & smart console auto-lock',
    ],
    arenas: 'Gaming Arcades · Studios · Salons · Turfs',
  },
  {
    icon: Users,
    title: 'Employee Management',
    short: 'Employee',
    tagline: 'Shifts, PINs & commissions',
    subs: [
      { icon: ClipboardList, label: 'Rosters & PIN Clock-In' },
      { icon: Clock, label: 'Attendance & Payroll' },
    ],
    subtitle: 'Shifts, PIN clock-ins, role-based access, and stylist/staff commissions in one roster.',
    workflow:
      'Team members clock in via floor PIN at shift start. Role rules restrict void/discount permissions while calculating service commissions and payroll summaries automatically.',
    steps: ['1. PIN Clock-In', '2. Role Locks', '3. Payroll Export'],
    caps: [
      'Weekly staff shift rosters & floor attendance logs',
      'Fast 4-digit PIN clock-in and manager void approvals',
      'Role-based permissions for cashiers, hosts & managers',
      'Automated monthly payroll & stylist commission payouts',
    ],
    arenas: 'Salons · Cafés · Multi-Branch Venues',
  },
  {
    icon: LayoutTemplate,
    title: 'Website Management',
    short: 'Website',
    tagline: 'Custom site & digital menu',
    subs: [
      { icon: Globe, label: 'SEO & Site Builder' },
      { icon: BookOpen, label: 'QR Menu & Widget' },
    ],
    subtitle: 'Launch your own branded booking website with SEO, Google reviews & live menus.',
    workflow:
      'Publish a custom domain booking site in minutes with real-time slot availability, digital food menus, and direct UPI checkout—zero marketplace commissions.',
    steps: ['1. Branded Site', '2. Direct Slots', '3. 0% UPI Pay'],
    caps: [
      'Custom venue storefront on your own domain',
      'Built-in SEO metadata & Google review homepage tab',
      'Interactive digital F&B menu & slot booking widget',
      'Customer engagement offers & repeat-visit promos',
    ],
    arenas: 'Studios · Outdoor Turfs · Salons · Arcades',
  },
  {
    icon: ChefHat,
    title: 'Kitchen Management',
    short: 'Kitchen',
    tagline: 'Live food orders & prep',
    subs: [
      { icon: Ticket, label: 'Live KOT & KDS' },
      { icon: AlarmClock, label: 'Prep & Station Route' },
    ],
    subtitle: 'Live food orders & prep routing directly linked to every table and station tab.',
    workflow:
      'Guests scan a table QR or order at the counter. Tickets split cleanly between barista & hot kitchen screens, run live prep timers, and merge straight into the guest’s play folio.',
    steps: ['1. Auto KOT', '2. Station Split', '3. Merged Tab'],
    caps: [
      'Live Kitchen Display (KDS) with colour-coded prep timers',
      'Station routing across café bar, grill & counter printers',
      'Auto-accept QR table orders & ingredient stock alerts',
      'Seat-to-tab tagging with manager void/comp approvals',
    ],
    arenas: 'Cafés · Gaming Arcades · Studios · Turfs',
  },
  {
    icon: CreditCard,
    title: 'Billing & Payments',
    short: 'Billing',
    tagline: 'GST checkout & split pay',
    subs: [
      { icon: Receipt, label: 'GST & Thermal Billing' },
      { icon: Wallet, label: 'Split Pay & Deposits' },
    ],
    subtitle: 'Unified GST invoicing, 80mm thermal prints, split tenders & 0%-commission UPI.',
    workflow:
      'Session play time, equipment rentals, and kitchen KOTs settle together on one GST-compliant bill with split UPI/cash tenders and instant WhatsApp receipts.',
    steps: ['1. Merged Folio', '2. Split Tender', '3. GST + Thermal'],
    caps: [
      'GSTIN-compliant invoices (CGST/SGST) & 80mm thermal prints',
      '0%-commission online UPI advance deposits straight to bank',
      'Split payments across UPI, card, cash & prepaid wallets',
      '6 financial report tabs with P&L & CSV exports',
    ],
    arenas: 'All Venues & Multi-Branch Franchises',
  },
]

/** The five operational modules as light cards with paired sub-modules; "View module" opens a detail drawer. */
export function ModuleCards() {
  const [active, setActive] = useState<number | null>(null)
  const demo = useBookDemo()
  const open = active !== null
  const mod = active !== null ? MODULES[active] : null

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActive(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <section id="modules" className="relative scroll-mt-16 overflow-hidden bg-background py-20 sm:py-28">
      {/* Soft rose / gold washes behind the cards. */}
      <div className="mk-blob pointer-events-none absolute -left-24 top-0 size-[26rem] rounded-full bg-primary/15 blur-3xl" />
      <div className="mk-blob pointer-events-none absolute -right-28 top-24 size-[24rem] rounded-full bg-[#e3b565]/20 blur-3xl" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-accent/60 to-transparent" />

      <div className="relative mx-auto max-w-[96rem] px-4 sm:px-6 lg:px-8 2xl:px-10">
        <SectionHeading
          eyebrow="All-in-one solution"
          title={
            <>
              Five Core <span className="mk-gradient-text">Modules</span>
            </>
          }
          subtitle="Specialized workflows built together — bookings, staff, site, kitchen, and billing in one OS."
        />

        <div className="mt-14 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 xl:gap-6">
          {MODULES.map(({ icon: Icon, title, tagline, subs }, i) => (
            <Reveal key={title} delay={i * 80} className="h-full">
              <div
                role="button"
                tabIndex={0}
                aria-haspopup="dialog"
                onClick={() => setActive(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setActive(i)
                  }
                }}
                className={cn(
                  'group flex h-full cursor-pointer flex-col rounded-2xl border bg-card p-5 shadow-lg xl:p-6 shadow-primary/5 transition duration-300 hover:-translate-y-1.5 hover:border-primary/30 hover:shadow-2xl hover:shadow-primary/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active === i ? 'border-primary ring-2 ring-primary/20' : 'border-border',
                )}
              >
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-accent text-primary transition duration-300 group-hover:scale-110 group-hover:bg-primary group-hover:text-primary-foreground">
                  <Icon size={20} />
                </span>

                <h3 className="mt-5 text-[15px] font-bold leading-tight tracking-tight">{title}</h3>
                <p className="mt-1 min-h-[2.5rem] text-xs leading-snug text-muted-foreground">{tagline}</p>

                <div className="mt-4 space-y-2.5">
                  {subs.map(({ icon: SubIcon, label }) => (
                    <div
                      key={label}
                      className="flex min-h-[4.25rem] items-center gap-3 rounded-xl border border-primary/10 bg-accent/70 px-3.5 py-3 transition duration-300 group-hover:border-primary/25 group-hover:bg-accent"
                    >
                      <SubIcon size={16} className="shrink-0 text-primary" />
                      <span className="text-[13px] font-semibold leading-snug">{label}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-auto flex items-center justify-between border-t border-border pt-3.5 text-xs font-bold text-primary">
                  <span>View module</span>
                  <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>

      {/* Slide-over drawer with the selected module's workflow and capabilities. */}
      <div className={cn('fixed inset-0 z-50', open ? 'visible' : 'invisible pointer-events-none')} role="dialog" aria-modal="true" aria-labelledby="module-drawer-title" aria-hidden={!open}>
        <div
          onClick={() => setActive(null)}
          className={cn('fixed inset-0 bg-foreground/30 backdrop-blur-[1px] transition-opacity duration-300', open ? 'opacity-100' : 'opacity-0')}
        />
        <div className="fixed inset-y-0 right-0 flex max-w-full pl-6">
          <div
            className={cn(
              'flex w-screen max-w-[460px] flex-col justify-between overflow-y-auto rounded-l-3xl border-y border-l border-border-strong bg-card shadow-2xl transition-transform duration-300 ease-out',
              open ? 'translate-x-0' : 'translate-x-full',
            )}
          >
            {mod && active !== null && (
              <>
                <div className="space-y-4 p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center rounded-full border border-primary/30 bg-accent px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-primary">
                        {String(active + 1).padStart(2, '0')} · Core Module
                      </span>
                      <h3 id="module-drawer-title" className="mt-2.5 text-xl font-extrabold tracking-tight sm:text-2xl">{mod.title}</h3>
                      <p className="mt-1 text-xs leading-snug text-muted-foreground">{mod.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActive(null)}
                      aria-label="Close module drawer"
                      className="shrink-0 rounded-xl p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
                    >
                      <X size={20} />
                    </button>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {MODULES.map((m, i) => (
                      <button
                        key={m.short}
                        type="button"
                        onClick={() => setActive(i)}
                        className={cn(
                          'whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-center text-[11px] transition',
                          i === active
                            ? 'border-primary bg-primary font-bold text-primary-foreground'
                            : 'border-border-strong bg-muted font-semibold text-muted-foreground hover:border-primary/40',
                        )}
                      >
                        {m.short}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2.5 rounded-2xl border border-border-strong bg-muted p-3.5">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-primary">Workflow Summary</div>
                    <p className="text-xs font-medium leading-relaxed">{mod.workflow}</p>
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-center text-[10.5px] font-bold">
                      {mod.steps.map((s, n) => (
                        <div key={s} className={cn('whitespace-nowrap rounded-lg border border-border-strong bg-card px-1.5 py-1.5', n === 2 && 'text-success')}>
                          {s}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 text-[11px] font-extrabold uppercase tracking-wider">Key Capabilities</div>
                    <ul className="space-y-2 text-xs font-medium leading-snug">
                      {mod.caps.map((c) => (
                        <li key={c} className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-mint-border bg-success-bg text-[10px] font-bold text-success">✓</span>
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border-strong bg-accent px-3.5 py-2.5 text-[11.5px]">
                    <span className="font-bold text-muted-foreground">Built for</span>
                    <span className="text-right font-bold text-primary">{mod.arenas}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 border-t border-border-strong bg-muted px-5 py-4 sm:px-6">
                  <button
                    type="button"
                    onClick={() => {
                      setActive(null)
                      demo?.open(mod.title)
                    }}
                    disabled={!demo}
                    className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary-hover disabled:opacity-50 sm:text-[13px]"
                  >
                    <CalendarClock size={16} className="shrink-0" />
                    <span>Book a 15-Min Demo</span>
                    <ArrowRight size={14} className="shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActive(null)}
                    className="shrink-0 whitespace-nowrap rounded-xl border border-border-strong bg-card px-4 py-2.5 text-xs font-semibold transition hover:bg-accent"
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
