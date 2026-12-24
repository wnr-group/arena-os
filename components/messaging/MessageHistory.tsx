import { CheckCheck, MessageSquareText, SearchX } from 'lucide-react'
import { CHANNEL_LABELS, EVENT_LABELS, type MessageChannel, type MessageEvent } from '@/lib/messaging/channels'
import type { MessageHistoryRow } from '@/lib/messaging/settings'
import { EmptyState } from '@/components/ui/EmptyState'
import { PaginationBar } from '@/components/ui/PaginationBar'
import { MessageFilters } from './MessageFilters'
import { ChannelTile } from './ChannelIcon'

const STATUS_STYLE: Record<string, string> = {
  sent: 'bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:text-emerald-400',
  delivered: 'bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:text-emerald-400',
  queued: 'bg-blue-500/12 text-blue-700 ring-blue-500/25 dark:text-blue-400',
  failed: 'bg-destructive/10 text-destructive ring-destructive/25',
  skipped: 'bg-amber-500/12 text-amber-700 ring-amber-500/30 dark:text-amber-400',
}

const REASON_LABELS: Record<string, string> = {
  insufficient: 'Not enough credits',
  disabled: 'Messaging was switched off',
  no_phone: 'No phone number',
  no_settings: 'Messaging not set up',
  not_configured: 'Sending is not set up for this channel',
}

function dateOf(d: Date): string {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}
function timeOf(d: Date): string {
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d)
}

function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${
        STATUS_STYLE[status] ?? 'bg-muted text-muted-foreground ring-border'
      }`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {status}
    </span>
  )
}

function ChannelCell({ channel }: { channel: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <ChannelTile channel={channel} />
      {CHANNEL_LABELS[channel as MessageChannel] ?? channel}
    </span>
  )
}

/** One page of this business's messages. Phones arrive already masked for the viewer's role. */
export function MessageHistory({
  rows,
  total,
  page,
  pageSize,
  defaultPageSize,
  query,
  filtered,
  viewerIsOwner,
}: {
  rows: MessageHistoryRow[]
  total: number
  page: number
  pageSize: number
  defaultPageSize: number
  /** Active filters, carried onto every pagination link. */
  query: Record<string, string>
  filtered: boolean
  viewerIsOwner: boolean
}) {
  return (
    <section className="page-enter overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <header className="flex items-start gap-4 border-b border-border bg-gradient-to-r from-accent/50 to-transparent px-5 py-4 sm:px-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
          <CheckCheck size={20} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-6">Message history</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            Every confirmation and cancellation message, newest first.
            {viewerIsOwner ? '' : ' Phone numbers are partly hidden.'}
          </p>
        </div>
      </header>

      <MessageFilters canSearchPhone={viewerIsOwner} />

      {rows.length === 0 ? (
        <div className="p-5 sm:p-6">
          {filtered ? (
            <EmptyState icon={SearchX} title="No messages match" description="Try a different search or clear the filters." />
          ) : (
            <EmptyState
              icon={MessageSquareText}
              title="No messages yet"
              description="Messages appear here as soon as a booking is confirmed or cancelled."
            />
          )}
        </div>
      ) : (
        <>
          {/* Wide screens: a table. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-6 py-3 font-semibold">Booking</th>
                  <th className="px-3 py-3 font-semibold">Channel</th>
                  <th className="px-3 py-3 font-semibold">Recipient</th>
                  <th className="px-3 py-3 font-semibold">Sent</th>
                  <th className="px-3 py-3 text-right font-semibold">Credits</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-accent/30">
                    <td className="px-6 py-3.5">
                      <p className="font-medium">{r.bookingNumber ?? 'Deleted booking'}</p>
                      <p className="text-xs text-muted-foreground">{EVENT_LABELS[r.event as MessageEvent] ?? r.event}</p>
                    </td>
                    <td className="px-3 py-3.5">
                      <ChannelCell channel={r.channel} />
                    </td>
                    <td className="px-3 py-3.5 tabular-nums">{r.phone}</td>
                    <td className="px-3 py-3.5">
                      <p className="tabular-nums">{dateOf(r.createdAt)}</p>
                      <p className="text-xs tabular-nums text-muted-foreground">{timeOf(r.createdAt)}</p>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">{r.creditsCharged}</td>
                    <td className="px-6 py-3.5">
                      <StatusPill status={r.status} />
                      {r.skipReason && (
                        <p className="mt-1 max-w-48 text-xs text-muted-foreground">
                          {REASON_LABELS[r.skipReason] ?? r.skipReason}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phones: stacked cards. */}
          <ul className="divide-y divide-border md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="space-y-2 px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{r.bookingNumber ?? 'Deleted booking'}</p>
                    <p className="text-xs text-muted-foreground">{EVENT_LABELS[r.event as MessageEvent] ?? r.event}</p>
                  </div>
                  <StatusPill status={r.status} />
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <ChannelCell channel={r.channel} />
                  <span className="tabular-nums text-muted-foreground">
                    {r.creditsCharged} {r.creditsCharged === 1 ? 'credit' : 'credits'}
                  </span>
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {r.phone} · {dateOf(r.createdAt)}, {timeOf(r.createdAt)}
                </p>
                {r.skipReason && (
                  <p className="text-xs text-muted-foreground">{REASON_LABELS[r.skipReason] ?? r.skipReason}</p>
                )}
              </li>
            ))}
          </ul>

          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={total}
            label="Messages"
            basePath="/dashboard/settings/messaging"
            query={query}
            defaultPageSize={defaultPageSize}
            className="border-t border-border bg-muted/30 px-5 py-3 sm:px-6"
          />
        </>
      )}
    </section>
  )
}
