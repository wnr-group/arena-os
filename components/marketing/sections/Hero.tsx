'use client'

import { useState, type CSSProperties, type ReactNode } from 'react'
import Image from 'next/image'
import { ArrowRight, ChevronLeft, ChevronRight, Gamepad2, Glasses, Mic2, Radio, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { heroAccentFont } from '@/lib/fonts'

/** How long each slide stays up (also drives the tab progress bar). */
const DWELL_MS = 7000

type Slide = {
  id: string
  venue: string
  icon: LucideIcon
  image: string
  alt: string
  /** Keeps the subjects (always on the right of these photos) in frame on narrow screens. */
  position: string
  headline: ReactNode
  body: string
}

const gold = 'text-[#e3b565]'
/** Highlighted phrase: elegant italic serif in gold, set a touch larger to match the sans x-height. */
const accent = `${heroAccentFont.className} ${gold} font-normal italic tracking-normal text-[1.12em]`

const SLIDES: Slide[] = [
  {
    id: 'gaming',
    venue: 'Gaming cafés',
    icon: Gamepad2,
    image: '/marketing/hero/gaming-cafe.webp',
    alt: 'Two friends playing a football game on a console in a gaming café',
    position: 'object-[72%_center]',
    headline: (
      <>
        Every console, every minute — <span className={accent}>billed to the paisa.</span>
      </>
    ),
    body: 'Start a timer for walk-ins, run happy-hour pricing and memberships, and close the bill with GST and UPI — all from one screen.',
  },
  {
    id: 'vr',
    venue: 'VR centres',
    icon: Glasses,
    image: '/marketing/hero/vr-centre.webp',
    alt: 'A player in a VR headset swinging controllers while a friend laughs beside him',
    position: 'object-[74%_center]',
    headline: (
      <>
        Every headset slot sold, <span className={accent}>every session on the clock.</span>
      </>
    ),
    body: 'Let players book a time online, start and time each session at the desk, and sell packages, memberships and food in the same bill.',
  },
  {
    id: 'restaurant',
    venue: 'Restaurants',
    icon: UtensilsCrossed,
    image: '/marketing/hero/restaurant.webp',
    alt: 'A waiter serving a dish to a couple at a candle-lit restaurant table',
    position: 'object-[70%_center]',
    headline: (
      <>
        From the table to the kitchen in <span className={accent}>a single tap.</span>
      </>
    ),
    body: 'Table QR and dine-in orders land on a live kitchen screen with KOT tickets, while splits, advances and GST invoices stay in sync.',
  },
  {
    id: 'recording',
    venue: 'Recording studios',
    icon: Mic2,
    image: '/marketing/hero/recording-studio.webp',
    alt: 'A sound engineer at a mixing desk with a vocalist recording behind the glass',
    position: 'object-[68%_center]',
    headline: (
      <>
        Studio time, booked and paid <span className={accent}>before they arrive.</span>
      </>
    ),
    body: 'Customers pick a slot on your own branded site, pay a deposit and get a QR confirmation. You see every room and session on one calendar.',
  },
  {
    id: 'podcast',
    venue: 'Podcast studios',
    icon: Radio,
    image: '/marketing/hero/podcast-studio.webp',
    alt: 'Two hosts recording a podcast across a wooden table in a studio',
    position: 'object-[66%_center]',
    headline: (
      <>
        Never lose a recording slot to <span className={accent}>a missed call.</span>
      </>
    ),
    body: 'Live availability with no double bookings, payment at the time of booking, and reports that show exactly how the studio is earning.',
  },
]

/**
 * Full-viewport hero carousel (the viewport minus the sticky nav). Each slide is a venue Arena OS is built
 * for; the persistent strip says what the product is, so a first-time visitor understands it on any slide.
 * Autoplays continuously, supports arrows, tabs, keyboard and swipe. Reduced-motion users get no
 * autoplay and no zoom.
 */
export function Hero() {
  const [index, setIndex] = useState(0)
  const [touchX, setTouchX] = useState<number | null>(null)

  const go = (i: number) => setIndex((i + SLIDES.length) % SLIDES.length)
  const next = () => go(index + 1)
  const prev = () => go(index - 1)

  return (
    <section
      id="home"
      aria-roledescription="carousel"
      aria-label="Arena OS for every kind of venue"
      className="relative h-[calc(100svh-4rem)] min-h-[36rem] scroll-mt-16 overflow-hidden bg-[#1c0a17] text-white"
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') prev()
        if (e.key === 'ArrowRight') next()
      }}
      onTouchStart={(e) => setTouchX(e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX === null) return
        const dx = e.changedTouches[0].clientX - touchX
        if (Math.abs(dx) > 50) (dx < 0 ? next : prev)()
        setTouchX(null)
      }}
    >
      {/* photos: crossfade, with a slow push-in on the active one */}
      {SLIDES.map((s, i) => {
        const active = i === index
        return (
          <div
            key={s.id}
            aria-hidden={!active}
            className={cn('absolute inset-0 transition-opacity duration-1000 ease-in-out', active ? 'opacity-100' : 'opacity-0')}
          >
            <div
              className={cn(
                'absolute inset-0 motion-reduce:transform-none motion-reduce:transition-none',
                active
                  ? 'scale-110 transition-transform duration-[9000ms] ease-out'
                  : 'scale-100 [transition-delay:1200ms] [transition-duration:0s]',
              )}
            >
              <Image
                src={s.image}
                alt={s.alt}
                fill
                priority={i === 0}
                sizes="100vw"
                className={cn('object-cover md:object-center', s.position)}
              />
            </div>
          </div>
        )
      })}

      {/* light scrim: just enough on the text side to keep copy readable, photo stays vivid */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#1c0a17]/75 via-[#1c0a17]/25 to-transparent max-md:from-[#1c0a17]/50 max-md:via-[#1c0a17]/50 max-md:to-[#1c0a17]/30" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#1c0a17]/60 to-transparent" />

      {/* copy */}
      <div className="relative mx-auto flex h-full max-w-7xl flex-col justify-center px-4 pb-28 pt-10 sm:px-6 sm:pb-32">
        <div className="grid max-w-3xl">
          {SLIDES.map((s, i) => {
            const active = i === index
            const Icon = s.icon
            const stagger = (n: number): CSSProperties => ({ transitionDelay: active ? `${300 + n * 110}ms` : '0ms' })
            const rise = cn(
              'transition-all duration-700 ease-out motion-reduce:transition-none',
              active ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-5 opacity-0',
            )
            return (
              <div
                key={s.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${SLIDES.length}: ${s.venue}`}
                aria-hidden={!active}
                className="col-start-1 row-start-1"
              >
                <p className={cn('inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em]', gold, rise)} style={stagger(0)}>
                  <Icon size={16} />
                  For {s.venue}
                </p>
                <h1 className={cn('mt-4 text-3xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.5rem]', rise)} style={stagger(1)}>
                  {s.headline}
                </h1>
                <p className={cn('mt-5 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg', rise)} style={stagger(2)}>
                  {s.body}
                </p>
                <div className={cn('mt-7 flex flex-col gap-3 sm:flex-row', rise)} style={stagger(3)}>
                  <a
                    href="#modules"
                    tabIndex={active ? 0 : -1}
                    className="mk-shine inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#f3dba0] via-[#e3b565] to-[#d49a3a] px-7 py-3.5 text-base font-bold text-[#34122a] shadow-lg shadow-[#e3b565]/20 transition hover:-translate-y-0.5"
                  >
                    Explore the platform
                    <ArrowRight size={18} />
                  </a>
                  <a
                    href="#pricing"
                    tabIndex={active ? 0 : -1}
                    className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/5 px-7 py-3.5 text-base font-semibold backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/15"
                  >
                    See pricing
                  </a>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* controls: a dot per venue (the active one stretches and fills over the dwell time, then advances), plus arrows */}
      <div className="absolute inset-x-0 bottom-0">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 pb-6 sm:px-6 sm:pb-8">
          <div className="flex items-center gap-2.5" role="tablist" aria-label="Choose a venue type">
            {SLIDES.map((s, i) => {
              const active = i === index
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={s.venue}
                  title={s.venue}
                  onClick={() => go(i)}
                  className="flex h-5 items-center"
                >
                  <span
                    className={cn(
                      'relative block h-2 overflow-hidden rounded-full transition-all duration-300',
                      active ? 'w-10 bg-white/35' : 'w-2 bg-white/50 hover:bg-white/80',
                    )}
                  >
                    {active && (
                      <span
                        key={index}
                        className="mk-progress absolute inset-0 rounded-full bg-[#e3b565]"
                        style={{ '--mk-dur': `${DWELL_MS}ms` } as CSSProperties}
                        onAnimationEnd={next}
                      />
                    )}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex shrink-0 gap-2">
            {([
              { label: 'Previous slide', onClick: prev, Icon: ChevronLeft },
              { label: 'Next slide', onClick: next, Icon: ChevronRight },
            ] as const).map(({ label, onClick, Icon }) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                onClick={onClick}
                className="flex size-10 items-center justify-center rounded-full border border-white/30 bg-black/20 backdrop-blur transition hover:border-[#e3b565]/60 hover:bg-[#e3b565] hover:text-[#34122a]"
              >
                <Icon size={18} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
