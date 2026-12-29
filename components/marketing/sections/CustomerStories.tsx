import { Clock, ShieldCheck, Star, TrendingUp, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { Reveal } from '../ui/Reveal'

const STORIES: {
  venue: string
  result: { icon: LucideIcon; text: string }
  quote: string
  initials: string
  name: string
  role: string
  /** Filled burgundy avatar, or the soft outlined one. */
  solid: boolean
}[] = [
  {
    venue: 'Gaming / Arcade',
    result: { icon: TrendingUp, text: 'Saved ₹18,000/mo in Overtime Leaks' },
    quote:
      'Staff used to forget pausing PS5 timers and argue over overruns. Now consoles lock automatically when the timer ends and snack KOTs merge onto one bill.',
    initials: 'RD',
    name: 'Rohan Deshmukh',
    role: 'Founder, Respawn Gaming Lounge · Pune',
    solid: true,
  },
  {
    venue: 'Outdoor / Turfs',
    result: { icon: ShieldCheck, text: 'Zero Double-Bookings · 0% UPI Fee' },
    quote:
      'Third-party apps took 12% per booking while WhatsApp slots clashed with walk-ins. Our Arena OS site takes 50% UPI advance straight to our bank with zero overlaps.',
    initials: 'SN',
    name: 'Siddharth Nair',
    role: 'Co-Founder, TurfBox Sports Arena · Bengaluru',
    solid: false,
  },
  {
    venue: 'Café & Lounge',
    result: { icon: Clock, text: 'Cut Weekend Checkout Time by 65%' },
    quote:
      'Running café tables, kitchen KOTs, happy hours, and staff rosters across three tools was Friday-night chaos. Now GST billing and orders run on one screen.',
    initials: 'MK',
    name: 'Meera Kulkarni',
    role: 'Owner, Roast & Play Café · Mumbai',
    solid: true,
  },
]

export function CustomerStories() {
  return (
    <section id="testimonials" className="relative overflow-hidden border-t border-border-strong bg-muted py-16 sm:py-20">
      <div className="relative z-10 mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-12 max-w-4xl text-center">
          <Reveal>
            <span className="inline-flex items-center rounded-full border border-primary/35 bg-accent px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-widest text-primary">
              Customer Stories
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h2 className="mt-5 text-2xl font-extrabold leading-[1.18] tracking-tight sm:text-3xl lg:whitespace-nowrap lg:text-[34px] xl:text-[36px]">
              Trusted by <span className="mk-gradient-text">venue owners</span> across India
            </h2>
          </Reveal>
          <Reveal delay={160}>
            <p className="mx-auto mt-4 max-w-3xl text-sm font-medium leading-relaxed text-muted-foreground sm:text-[15px]">
              See how cafés, gaming arcades, salons, studios, and turfs eliminated revenue leaks and saved hours weekly.
            </p>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-3">
          {STORIES.map(({ venue, result, quote, initials, name, role, solid }, i) => (
            <Reveal key={name} delay={i * 100} className="h-full">
              <figure className="flex h-full flex-col justify-between rounded-2xl border border-border-strong bg-card p-6 shadow-lg shadow-primary/5 transition duration-200 hover:border-primary/40">
                <div>
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1" role="img" aria-label="5 out of 5 stars">
                      {Array.from({ length: 5 }, (_, n) => (
                        <Star key={n} className="size-3.5 fill-[#e3b565] text-[#e3b565]" aria-hidden />
                      ))}
                    </div>
                    <span className="rounded-full border border-border-strong bg-muted px-2.5 py-0.5 text-[10.5px] font-bold text-primary">{venue}</span>
                  </div>
                  <div className="mb-4 inline-flex items-center gap-1.5 rounded-md border border-mint-border bg-success-bg px-2.5 py-1 text-[11px] font-semibold text-success">
                    <result.icon className="size-3.5 shrink-0" />
                    <span>{result.text}</span>
                  </div>
                  <blockquote className="text-[13px] italic leading-[1.65]">“{quote}”</blockquote>
                </div>
                <figcaption className="mt-6 flex items-center gap-3.5 border-t border-border-strong pt-4">
                  <span
                    className={cn(
                      'flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold shadow-sm',
                      solid ? 'bg-primary text-primary-foreground' : 'border border-primary/35 bg-accent text-primary',
                    )}
                  >
                    {initials}
                  </span>
                  <div>
                    <div className="text-xs font-extrabold sm:text-sm">{name}</div>
                    <div className="text-[11px] text-muted-foreground">{role}</div>
                  </div>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
