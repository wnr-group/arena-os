import {
  CalendarCheck,
  CalendarClock,
  ChefHat,
  Clock,
  CreditCard,
  FileText,
  Globe,
  LayoutTemplate,
  Search,
  Timer,
  UserCheck,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react'
import { Reveal } from '../ui/Reveal'
import { SectionHeading } from '../ui/SectionHeading'

type Sub = { icon: LucideIcon; label: string }

const MODULES: { icon: LucideIcon; title: string; tagline: string; subs: [Sub, Sub] }[] = [
  {
    icon: CalendarCheck,
    title: 'Booking Management',
    tagline: 'Optimize traffic & reservations',
    subs: [
      { icon: Timer, label: 'Walk-In Timer & POS' },
      { icon: CalendarClock, label: 'Online Reservations & Waitlists' },
    ],
  },
  {
    icon: Users,
    title: 'Employee Management',
    tagline: 'Manage shifts, attendance & payroll',
    subs: [
      { icon: CalendarClock, label: 'Staff Rosters & Scheduling' },
      { icon: UserCheck, label: 'Attendance & Performance' },
    ],
  },
  {
    icon: Globe,
    title: 'Website Management',
    tagline: 'Custom site builder & digital menus',
    subs: [
      { icon: Search, label: 'SEO & Site Customization' },
      { icon: LayoutTemplate, label: 'Digital Menu & Booking Widget' },
    ],
  },
  {
    icon: ChefHat,
    title: 'Kitchen Management',
    tagline: 'Coordinate food service & order prep',
    subs: [
      { icon: UtensilsCrossed, label: 'KOT & Kitchen Display (KDS)' },
      { icon: Clock, label: 'Prep Timers & Station Routing' },
    ],
  },
  {
    icon: CreditCard,
    title: 'Billing & Payments',
    tagline: 'Seamless checkout & invoicing',
    subs: [
      { icon: FileText, label: 'GST Invoicing & Thermal Printing' },
      { icon: CreditCard, label: 'Split Payments & Advance Deposits' },
    ],
  },
]

/** The five operational modules as light cards with paired sub-modules, just above the feature showcase. */
export function ModuleCards() {
  return (
    <section id="modules" className="relative scroll-mt-16 overflow-hidden bg-background py-20 sm:py-28">
      {/* Soft rose / gold washes behind the cards. */}
      <div className="mk-blob pointer-events-none absolute -left-24 top-0 size-[26rem] rounded-full bg-primary/15 blur-3xl" />
      <div className="mk-blob pointer-events-none absolute -right-28 top-24 size-[24rem] rounded-full bg-[#e3b565]/20 blur-3xl" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-accent/60 to-transparent" />

      <div className="relative mx-auto max-w-[96rem] px-4 sm:px-6 lg:px-8 2xl:px-10">
        <SectionHeading
          eyebrow="All-in-one solution"
          title="Modules We Serve"
          subtitle="Five core systems designed specifically for modern venues, with specialized sub-modules built for every need."
        />

        <div className="mt-14 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 xl:gap-6">
          {MODULES.map(({ icon: Icon, title, tagline, subs }, i) => (
            <Reveal key={title} delay={i * 80} className="h-full">
              <div className="group flex h-full flex-col rounded-2xl border border-border bg-card p-5 shadow-lg xl:p-6 shadow-primary/5 transition duration-300 hover:-translate-y-1.5 hover:border-primary/30 hover:shadow-2xl hover:shadow-primary/15">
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
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
