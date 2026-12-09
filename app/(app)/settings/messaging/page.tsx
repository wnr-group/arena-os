import { redirect } from 'next/navigation'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { loadMessagingView } from '@/lib/messaging/settings'
import { MessagingSettings } from '@/components/messaging/MessagingSettings'
import { MessageHistory } from '@/components/messaging/MessageHistory'

export default async function MessagingSettingsPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  // Presentation only — the actions call requireManager() themselves and the
  // messaging tables only return rows to an owner/manager (RLS).
  if (!isManager(ctx.role)) redirect('/dashboard')

  const { view, history } = await loadMessagingView(ctx)

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-semibold">Booking messages</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Confirmation and cancellation messages sent to customers about their bookings. Only owners
        and managers can see this page.
      </p>
      <div className="mt-6 space-y-6">
        <MessagingSettings view={view} />
        <MessageHistory rows={history} viewerIsOwner={ctx.role === 'owner'} />
      </div>
    </div>
  )
}
