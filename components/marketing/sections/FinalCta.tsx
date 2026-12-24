import Link from 'next/link'
import { CalendarClock, LayoutDashboard } from 'lucide-react'
import { Reveal } from '../ui/Reveal'
import { BookDemoButton } from '../BookDemo'
import type { MarketingViewer } from '../viewer'

export function FinalCta({ viewer = null }: { viewer?: MarketingViewer } = {}) {
  return (
    <section className="bg-background px-4 pb-20 sm:px-6 sm:pb-28">
      <Reveal direction="scale">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] border border-border-strong bg-gradient-to-br from-[#fceef1] via-white to-[#fff4de] px-6 py-16 text-center shadow-xl shadow-primary/10 sm:px-12 sm:py-20">
          <div className="mk-blob pointer-events-none absolute -left-20 -top-20 size-72 rounded-full bg-primary/15 blur-3xl" />
          <div className="mk-blob pointer-events-none absolute -bottom-24 -right-16 size-72 rounded-full bg-[#d49a3a]/25 blur-3xl [animation-delay:-8s]" />

          <div className="relative">
            <h2 className="mx-auto max-w-3xl text-3xl font-extrabold text-foreground tracking-tight sm:text-5xl sm:leading-[1.1]">
              Ready to run a smarter venue?
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-base text-muted-foreground sm:text-lg">
              Create your workspace today and share your booking link with customers the same day.
            </p>
            {!viewer && (
              <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <BookDemoButton className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-background px-8 py-3.5 text-base font-semibold shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 sm:w-auto">
                  <CalendarClock size={18} />
                  Book a 15-Min Demo
                </BookDemoButton>
                <Link
                  href="/login"
                  className="inline-flex w-full items-center justify-center rounded-xl bg-primary px-8 py-3.5 text-base font-semibold text-white shadow-lg shadow-primary/25 transition hover:-translate-y-0.5 hover:bg-primary/90 sm:w-auto"
                >
                  Sign in
                </Link>
              </div>
            )}
            {viewer?.isPlatformAdmin && (
              <div className="mt-9 flex justify-center">
                <Link
                  href="/admin"
                  className="mk-shine inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-8 py-3.5 text-base font-bold text-white shadow-lg shadow-primary/25 transition hover:-translate-y-0.5 hover:bg-primary/90 sm:w-auto"
                >
                  <LayoutDashboard size={18} />
                  Open admin panel
                </Link>
              </div>
            )}
          </div>
        </div>
      </Reveal>
    </section>
  )
}
