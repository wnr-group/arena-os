import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { CalendarClock, Check, Clock } from 'lucide-react'
import { currentTenantSlug } from '@/lib/tenant/context'
import { getCurrentUser } from '@/lib/auth/session'
import { MarketingShell } from '@/components/marketing/MarketingShell'
import { DemoStatusBadge, SurveyList, fmtDateTime, fmtTime } from '@/components/platform/demo/shared'
import { windowLabel } from '@/lib/demo/constants'
import { myBooking } from '@/lib/demo/service'

export const metadata: Metadata = { title: 'Your demo booking — Arena OS', robots: { index: false } }

/**
 * A visitor's own demo request. Root domain only, and only for the account that raised it:
 * someone else's reference — or one that does not exist — is the same 404, so a reference
 * cannot be used to learn whether a booking exists.
 */
export default async function MyDemoPage({ params }: { params: Promise<{ reference: string }> }) {
  if (await currentTenantSlug()) notFound()
  const { reference } = await params
  if (!/^DEMO-[A-Za-z0-9]{6}$/.test(reference)) notFound()

  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/demo/${reference.toUpperCase()}`)}`)

  const b = await myBooking(user.id, reference)
  if (!b) notFound()

  const open = b.status === 'pending' || b.status === 'confirmed' || b.status === 'rescheduled'

  return (
    <MarketingShell>
      <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Demo booking</p>
            <h1 className="mt-1 font-mono text-2xl font-extrabold tracking-wider sm:text-3xl">{b.reference}</h1>
          </div>
          <DemoStatusBadge status={b.status} />
        </div>

        <section className="mt-6 rounded-2xl border border-border-strong bg-card p-5 sm:p-6">
          {b.scheduledStart && b.scheduledEnd && open ? (
            <div className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success">
                <Check size={20} aria-hidden />
              </span>
              <div>
                <p className="font-bold">Your demo is confirmed</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {fmtDateTime(b.scheduledStart, b.timezone)} – {fmtTime(b.scheduledEnd, b.timezone)} IST
                  {b.durationMinutes ? ` · ${b.durationMinutes} min` : ''}
                  {b.representativeName ? ` · with ${b.representativeName}` : ''}
                </p>
              </div>
            </div>
          ) : b.status === 'pending' ? (
            <div className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-warning-bg text-warning">
                <Clock size={20} aria-hidden />
              </span>
              <div>
                <p className="font-bold">Waiting for confirmation</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Our team will try to reach you between {windowLabel(b.preferredWindow)} IST and confirm an exact time. Nothing is scheduled yet.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-neutral-bg text-neutral">
                <CalendarClock size={20} aria-hidden />
              </span>
              <p className="text-sm text-muted-foreground">
                This demo is {b.status === 'completed' ? 'completed' : b.status === 'no_show' ? 'marked as missed' : 'cancelled'}. You can request another from the home page.
              </p>
            </div>
          )}
        </section>

        <section className="mt-4 rounded-2xl border border-border-strong bg-card p-5 sm:p-6">
          <h2 className="text-sm font-bold">Your details</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {[
              ['Name', b.fullName],
              ['Email', b.email],
              ['Phone / WhatsApp', b.phone],
              ['Best time to contact you (IST)', windowLabel(b.preferredWindow)],
              ['Requested on', fmtDateTime(b.createdAt, b.timezone)],
              ...(b.interest ? [['Interested in', b.interest]] : []),
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 break-words font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        {b.survey && (
          <section className="mt-4 rounded-2xl border border-border-strong bg-card p-5 sm:p-6">
            <h2 className="mb-3 text-sm font-bold">Your survey answers</h2>
            <SurveyList survey={b.survey} />
          </section>
        )}
      </div>
    </MarketingShell>
  )
}
