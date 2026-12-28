import { notFound } from 'next/navigation'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/session'
import { PageHeader, SectionCard } from '@/components/platform/ui/primitives'
import { DemoActions } from '@/components/platform/demo/DemoActions'
import { DemoStatusBadge, SurveyList, fmtDate, fmtDateTime, fmtTime } from '@/components/platform/demo/shared'
import { windowLabel, type DemoStatus } from '@/lib/demo/constants'
import { bookingDetail, listRepresentatives, loadSettings } from '@/lib/demo/service'
import { requirePlatformAdmin } from '@/lib/platform/guard'
import { addDays, todayInZone } from '@/lib/booking/time'

const ACTION_LABEL: Record<string, string> = {
  created: 'Request created',
  confirmed: 'Confirmed',
  rescheduled: 'Rescheduled',
  reassigned: 'Representative changed',
  cancelled: 'Cancelled',
  completed: 'Marked completed',
  no_show: 'Marked no-show',
  note: 'Notes updated',
}

function Field({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium">{children ?? <span className="text-subtle-foreground">—</span>}</dd>
    </div>
  )
}

export default async function DemoBookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null
  await requirePlatformAdmin()

  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) notFound()
  const detail = await bookingDetail(id)
  if (!detail) notFound()

  const { booking: b, history, timezone } = detail
  const [reps, settings] = await Promise.all([listRepresentatives(), loadSettings()])
  const repName = (rid: unknown) => reps.find((r) => r.id === rid)?.label ?? 'Unknown'
  const today = todayInZone(timezone)

  return (
    <div>
      <PageHeader
        back={{ href: '/admin/demo-bookings', label: 'All demo bookings' }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono tracking-wider">{b.reference}</span>
            <DemoStatusBadge status={b.status} />
          </span>
        }
        description={`Requested ${fmtDateTime(b.createdAt, timezone)} · last updated ${fmtDateTime(b.updatedAt, timezone)}`}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SectionCard title="Customer">
            <dl className="grid gap-4 p-5 sm:grid-cols-2">
              <Field k="Name">{b.fullName}</Field>
              <Field k="Email">
                <a href={`mailto:${b.email}`} className="text-primary hover:underline">{b.email}</a>
              </Field>
              <Field k="Phone / WhatsApp">
                <a href={`tel:${b.phone}`} className="text-primary hover:underline">{b.phone}</a>
              </Field>
              <Field k="Account">{detail.accountEmail ? `${detail.accountName ?? detail.accountEmail}${detail.accountName ? ` · ${detail.accountEmail}` : ''}` : 'Account deleted'}</Field>
              <Field k="Business">{detail.businessName}</Field>
              <Field k="Booked from">{b.interest}</Field>
            </dl>
          </SectionCard>

          <SectionCard title="Business & survey" description={b.survey ? undefined : 'The customer skipped the survey.'}>
            <div className="p-5">
              <SurveyList survey={b.survey} />
            </div>
          </SectionCard>

          <SectionCard title="Booking history">
            <ol className="divide-y">
              {history.map((h) => {
                const d = (h.detail ?? {}) as Record<string, unknown>
                return (
                  <li key={h.id} className="px-5 py-3.5 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <p className="font-semibold">
                        {ACTION_LABEL[h.action] ?? h.action}
                        {h.fromStatus && h.toStatus && h.fromStatus !== h.toStatus && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {h.fromStatus.replace('_', '-')} → {h.toStatus.replace('_', '-')}
                          </span>
                        )}
                      </p>
                      <time className="text-xs text-muted-foreground" dateTime={h.createdAt.toISOString()}>
                        {fmtDateTime(h.createdAt, timezone)}
                      </time>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">by {h.actorName?.trim() || h.actorEmail || (h.action === 'created' ? 'the customer' : 'system')}</p>
                    {typeof d.start === 'string' && (
                      <p className="mt-1 text-xs">
                        Scheduled for {fmtDateTime(d.start, timezone)}
                        {typeof d.previousStart === 'string' && <> (was {fmtDateTime(d.previousStart, timezone)})</>}
                        {typeof d.representativeId === 'string' && <> with {repName(d.representativeId)}</>}
                      </p>
                    )}
                    {h.action === 'reassigned' && <p className="mt-1 text-xs">{d.from ? repName(d.from) : 'Unassigned'} → {repName(d.to)}</p>}
                    {typeof d.note === 'string' && d.note && <p className="mt-1 text-xs italic text-muted-foreground">“{d.note}”</p>}
                    {typeof d.reason === 'string' && d.reason && <p className="mt-1 text-xs italic text-muted-foreground">“{d.reason}”</p>}
                  </li>
                )
              })}
            </ol>
          </SectionCard>
        </div>

        <div className="space-y-6">
          <SectionCard title="Scheduling">
            <dl className="grid gap-4 p-5">
              <Field k="Preferred contact window (IST)">
                {windowLabel(b.preferredWindow)}
                <span className="block text-xs font-normal text-muted-foreground">A time to call — not a reserved slot.</span>
              </Field>
              <Field k="Appointment date">{b.scheduledStart ? fmtDate(b.scheduledStart, timezone) : null}</Field>
              <Field k="Appointment time">
                {b.scheduledStart && b.scheduledEnd ? `${fmtTime(b.scheduledStart, timezone)} – ${fmtTime(b.scheduledEnd, timezone)} IST` : null}
              </Field>
              <Field k="Duration">{b.durationMinutes ? `${b.durationMinutes} minutes` : null}</Field>
              <Field k="Representative">{detail.representativeName}</Field>
            </dl>
          </SectionCard>

          <SectionCard title="Manage">
            <div className="p-5">
              <DemoActions
                bookingId={b.id}
                status={b.status as DemoStatus}
                representativeId={b.representativeId}
                reps={reps.map((r) => ({ id: r.id, label: r.label }))}
                notes={b.adminNotes ?? ''}
                minDate={today}
                maxDate={addDays(today, settings.maxAdvanceDays)}
                currentDate={b.scheduledStart ? todayInZone(timezone, b.scheduledStart) : null}
              />
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
