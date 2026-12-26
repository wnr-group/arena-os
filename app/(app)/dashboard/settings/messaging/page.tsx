import { redirect } from 'next/navigation'
import { AlertTriangle, CheckCheck, MessageSquareText, Send } from 'lucide-react'
import { getActiveContext } from '@/lib/tenant/context'
import { requireFeaturePage } from '@/lib/platform/entitlement-guard'
import { isManager } from '@/lib/auth/roles'
import { HISTORY_PAGE_SIZE, loadMessagingView, parseHistoryFilters } from '@/lib/messaging/settings'
import { parsePageSize } from '@/lib/pagination'
import { MessagingSettings } from '@/components/messaging/MessagingSettings'
import { MessageHistory } from '@/components/messaging/MessageHistory'
import { PageHeader } from '@/components/ui/PageHeader'
import { StatCard } from '@/components/ui/StatCard'

export default async function MessagingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>
}) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  await requireFeaturePage(ctx, 'module.messaging')
  // Presentation only — the actions call requireManager() themselves and the
  // messaging tables only return rows to an owner/manager (RLS).
  if (!isManager(ctx.role)) redirect('/dashboard')

  const sp = await searchParams
  const filters = parseHistoryFilters(sp, parsePageSize(sp.size, HISTORY_PAGE_SIZE))
  const { view, history, total, page, stats } = await loadMessagingView(ctx, filters)

  // Only the active filters ride along on the pagination links.
  const query: Record<string, string> = {}
  for (const k of ['q', 'channel', 'status', 'event'] as const) if (filters[k]) query[k] = filters[k]

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Booking messages"
        description="Confirmation and cancellation messages sent to customers about their bookings. Only owners and managers can see this page."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={MessageSquareText} label="Total messages" value={stats.total} hint="Since you started" tint="rose" />
        <StatCard icon={Send} label="Messages sent" value={stats.sent} hint="Sent or delivered" tint="mint" />
        <StatCard icon={CheckCheck} label="Credits used" value={stats.credits} hint="WhatsApp 1 · SMS 2" tint="slate" />
        <StatCard
          icon={AlertTriangle}
          label="Skipped or failed"
          value={stats.skipped + stats.failed}
          hint={stats.skipped + stats.failed ? 'Not delivered to the customer' : 'Everything went out'}
          tint={stats.skipped + stats.failed ? 'amber' : 'mint'}
        />
      </div>

      <div className="mt-6 space-y-6">
        <MessagingSettings view={view} />
        <MessageHistory
          rows={history}
          total={total}
          page={page}
          pageSize={filters.pageSize}
          defaultPageSize={HISTORY_PAGE_SIZE}
          query={query}
          filtered={Object.keys(query).length > 0}
          viewerIsOwner={ctx.role === 'owner'}
        />
      </div>
    </div>
  )
}
