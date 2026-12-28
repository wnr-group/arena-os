import Link from 'next/link'
import { CalendarClock, ChefHat, MapPin, QrCode, ReceiptIndianRupee, Timer, Wallet } from 'lucide-react'
import { ArenaLogo } from '@/components/ui/ArenaLogo'
import { ArenaWordmark } from '@/components/marketing/ui/ArenaWordmark'
import { publicSiteFont } from '@/lib/fonts'
import { cn } from '@/lib/utils/cn'

/**
 * The frame shared by sign-in and sign-up: the form on the left, a dark brand panel on the right.
 *
 * The panel is drawn in CSS rather than a photo — there is no venue photography in the repo, and a
 * stock image of somebody else's business would say the wrong thing. It is a decorative `aria-hidden`
 * region and is hidden below `lg`, where the form takes the whole screen.
 */
export function AuthShell({
  topRight,
  variant,
  children,
}: {
  topRight?: React.ReactNode
  variant: 'signin' | 'signup'
  children: React.ReactNode
}) {
  return (
    <div className={cn('min-h-dvh bg-background text-foreground lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]', publicSiteFont.className)}>
      <div className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Arena OS home">
            <ArenaLogo className="h-8 w-auto" />
            <ArenaWordmark className="[&>span:first-child]:text-[1.2rem]" />
          </Link>
          {topRight && <p className="text-sm text-muted-foreground">{topRight}</p>}
        </header>

        <main className="flex flex-1 items-center justify-center px-6 pb-12 pt-4 sm:px-10">
          <div className="w-full max-w-[26rem]">{children}</div>
        </main>
      </div>

      <aside className="hidden p-4 lg:block" aria-hidden>
        <BrandPanel variant={variant} />
      </aside>
    </div>
  )
}

function Glass({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('rounded-2xl border border-border-strong bg-card/80 shadow-[0_8px_30px_rgb(139_34_66/0.08)] backdrop-blur-xl', className)}>{children}</div>
}

const COPY = {
  signup: {
    pill: ['Owner dashboard', 'Bookings, billing and kitchen'],
    quote: 'Every booking, bill and kitchen ticket — on one screen, from the first morning.',
    by: 'Set up in about two minutes',
  },
  signin: {
    pill: ['Welcome back', 'Pick up where you left off'],
    quote: 'Today’s floor, tonight’s bookings and the till — right where you left them.',
    by: 'Your venue, running on Arena OS',
  },
} as const

function BrandPanel({ variant }: { variant: 'signin' | 'signup' }) {
  const copy = COPY[variant]
  return (
    <div
      className="sticky top-4 flex h-[calc(100dvh-2rem)] min-h-[34rem] flex-col justify-between overflow-hidden rounded-[2rem] border border-border-strong p-6 text-foreground"
      style={{
        background:
          'radial-gradient(60% 45% at 15% 5%, rgb(139 34 66 / 0.14), transparent 62%), radial-gradient(45% 35% at 95% 30%, rgb(228 137 159 / 0.28), transparent 65%), radial-gradient(70% 50% at 50% 110%, rgb(139 34 66 / 0.12), transparent 60%), linear-gradient(165deg, var(--accent) 0%, var(--background) 100%)',
      }}
    >
      {/* fine grid, faded towards the edges */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage: 'linear-gradient(rgb(139 34 66 / 0.10) 1px, transparent 1px), linear-gradient(90deg, rgb(139 34 66 / 0.10) 1px, transparent 1px)',
          backgroundSize: '44px 44px',
          maskImage: 'radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent 78%)',
        }}
      />

      <div className="relative flex justify-end">
        <Glass className="px-4 py-2.5">
          <p className="text-sm font-semibold">{copy.pill[0]}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin size={12} aria-hidden /> {copy.pill[1]}
          </p>
        </Glass>
      </div>

      {/* a small, honest preview of the product: today's board */}
      <div className="relative mx-auto w-full max-w-md">
        <Glass className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Today</p>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[0.7rem] font-semibold text-emerald-700">
              <span className="size-1.5 rounded-full bg-emerald-500" /> Live
            </span>
          </div>
          <ul className="mt-3 space-y-2">
            {[
              ['PS5 Bay 3', '6:00 – 7:30 PM', 'Playing'],
              ['Studio A', '7:30 – 9:00 PM', 'Booked'],
              ['Table 12', 'Order #48', 'In kitchen'],
            ].map(([a, b, c]) => (
              <li key={a} className="flex items-center justify-between rounded-xl bg-accent/70 px-3 py-2.5">
                <div>
                  <p className="text-sm font-semibold">{a}</p>
                  <p className="text-xs text-muted-foreground">{b}</p>
                </div>
                <span className="rounded-full bg-card px-2.5 py-0.5 text-xs font-medium text-accent-foreground shadow-sm">{c}</span>
              </li>
            ))}
          </ul>
        </Glass>

        <div className="mt-3 grid grid-cols-3 gap-3">
          {[
            [Timer, 'Live timers', 'Billed to the minute'],
            [QrCode, '0% UPI', 'Advance on booking'],
            [ChefHat, 'Kitchen', 'KDS & merged tabs'],
          ].map(([Icon, t, s]) => {
            const I = Icon as typeof Timer
            return (
              <Glass key={t as string} className="flex items-start gap-2.5 p-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                  <I size={15} aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[0.8rem] font-semibold leading-tight">{t as string}</p>
                  <p className="mt-0.5 text-[0.7rem] leading-snug text-muted-foreground">{s as string}</p>
                </div>
              </Glass>
            )
          })}
        </div>
      </div>

      <Glass className="relative p-6">
        <p className="font-serif text-[1.65rem] italic leading-[1.25] tracking-tight">“{copy.quote}”</p>
        <div className="mt-5 flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-accent text-primary">
            {variant === 'signup' ? <CalendarClock size={18} aria-hidden /> : <Wallet size={18} aria-hidden />}
          </span>
          <div>
            <p className="text-sm font-semibold">Arena OS</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ReceiptIndianRupee size={12} aria-hidden /> {copy.by}
            </p>
          </div>
        </div>
      </Glass>
    </div>
  )
}
