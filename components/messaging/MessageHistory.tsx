import { CHANNEL_LABELS, EVENT_LABELS, type MessageChannel, type MessageEvent } from '@/lib/messaging/channels'
import type { MessageHistoryRow } from '@/lib/messaging/settings'

const STATUS_STYLE: Record<string, string> = {
  sent: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  delivered: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  queued: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  failed: 'bg-destructive/15 text-destructive',
  skipped: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
}

const REASON_LABELS: Record<string, string> = {
  insufficient: 'Not enough credits',
  disabled: 'Messaging was switched off',
  no_phone: 'No phone number',
  no_settings: 'Messaging not set up',
}

function when(d: Date): string {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(d)
}

/** The last messages for this business. Phones arrive already masked for the viewer's role. */
export function MessageHistory({ rows, viewerIsOwner }: { rows: MessageHistoryRow[]; viewerIsOwner: boolean }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <header className="px-5 pt-5 sm:px-6 sm:pt-6">
        <h2 className="text-base font-semibold">Message history</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          The latest {rows.length === 100 ? '100 ' : ''}messages.
          {viewerIsOwner ? '' : ' Phone numbers are partly hidden.'}
        </p>
      </header>

      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground sm:px-6">No messages yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border border-t border-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 py-3 sm:px-6">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {r.bookingNumber ?? 'Deleted booking'} ·{' '}
                  {EVENT_LABELS[r.event as MessageEvent] ?? r.event}
                </p>
                <p className="text-xs text-muted-foreground">
                  {CHANNEL_LABELS[r.channel as MessageChannel] ?? r.channel} · {r.phone} · {when(r.createdAt)}
                </p>
                {r.skipReason && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {REASON_LABELS[r.skipReason] ?? r.skipReason}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3 text-sm">
                <span className="tabular-nums text-muted-foreground">
                  {r.creditsCharged} {r.creditsCharged === 1 ? 'credit' : 'credits'}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status] ?? 'bg-muted text-muted-foreground'}`}
                >
                  {r.status}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
