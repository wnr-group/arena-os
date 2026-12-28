import { getCurrentUser } from '@/lib/auth/session'
import { PageHeader } from '@/components/platform/ui/primitives'
import { AvailabilityManager } from '@/components/platform/demo/AvailabilityManager'
import { listBlocked, listRepresentatives, loadSettings } from '@/lib/demo/service'
import { requirePlatformAdmin } from '@/lib/platform/guard'
import { todayInZone } from '@/lib/booking/time'

export default async function DemoAvailabilityPage() {
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null
  await requirePlatformAdmin()

  const [settings, blocked, reps] = await Promise.all([loadSettings(), listBlocked(), listRepresentatives()])

  return (
    <div>
      <PageHeader
        title="Demo availability"
        description="When demos can be booked. These rules decide which times you can offer when confirming a request."
      />
      <AvailabilityManager
        settings={settings}
        blockedDates={blocked.dates}
        blockedSlots={blocked.slots}
        reps={reps.map((r) => ({ id: r.id, label: r.label, hours: r.hours }))}
        today={todayInZone(settings.timezone)}
      />
    </div>
  )
}
