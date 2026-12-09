import Link from 'next/link'
import { getCurrentUser } from '@/lib/auth/session'
import { listMessagingOverview } from '@/lib/messaging/admin-data'

export default async function MessagingOverviewPage() {
  // The layout renders the "platform admins only" screen; return early so no
  // cross-tenant data is fetched for a non-admin. listMessagingOverview() also
  // enforces requirePlatformAdmin() itself.
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  const rows = await listMessagingOverview()
  // Low balances first, so they are easy to spot.
  const sorted = [...rows].sort((a, b) => {
    const low = (r: (typeof rows)[number]) => (r.platformEnabled && r.balance < r.threshold ? 0 : 1)
    return low(a) - low(b) || a.balance - b.balance
  })

  return (
    <div>
      <h1 className="text-2xl font-semibold">Messaging credits</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Balance and status per business. Businesses below their warning level are listed first.
      </p>

      <div className="mt-6 overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Company</th>
              <th className="px-4 py-3 font-medium">Messaging</th>
              <th className="px-4 py-3 font-medium">Owner switch</th>
              <th className="px-4 py-3 text-right font-medium">Balance</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const low = r.platformEnabled && r.balance < r.threshold
              return (
                <tr key={r.tenantId} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">{r.name}</td>
                  <td className="px-4 py-3">{r.platformEnabled ? 'Enabled' : 'Disabled'}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.ownerEnabled ? 'On' : 'Off'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className={low ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}>
                      {r.balance}
                    </span>
                    {low && <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">low</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/admin/companies/${r.tenantId}`} className="font-medium text-primary hover:underline">
                      Manage
                    </Link>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
