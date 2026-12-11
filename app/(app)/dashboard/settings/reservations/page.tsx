import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { hasEntitlement } from '@/lib/platform/entitlement-guard'
import { getReservationSettings } from '@/lib/reservations/data'
import { ReservationSettingsForm } from '@/components/settings/ReservationSettingsForm'

export default async function ReservationSettingsPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role) || ctx.tenant.industry !== 'restaurant') redirect('/dashboard')
  if (!(await hasEntitlement(ctx, 'module.table_reservations')) && !(await hasEntitlement(ctx, 'module.waitlist'))) redirect('/dashboard')

  const settings = await getReservationSettings(ctx)
  return (
    <div className="mx-auto max-w-2xl px-6 py-8">
      <PageHeader title="Reservations & waitlist"
        description={<>Let guests reserve a table for a time and party size. Everything stays off until you switch it on.</>}
      />
      <ReservationSettingsForm initial={settings} />
    </div>
  )
}
