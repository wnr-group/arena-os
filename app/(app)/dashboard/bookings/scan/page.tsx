import { gatePage } from '@/lib/platform/feature-gate'
import { getActiveContext } from '@/lib/tenant/context'
import { PageHeader } from '@/components/ui/PageHeader'
import { ScanCheckIn } from '@/components/bookings/ScanCheckIn'

export default async function ScanCheckInPage() {
  await gatePage('module.checkin_scan')
  const ctx = await getActiveContext()
  if (!ctx) return null

  return (
    <div className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Check-in Scan"
        description={<>Scan a customer&apos;s booking QR — or type/paste their code — to mark them checked in.</>}
      />
      <ScanCheckIn />
    </div>
  )
}
