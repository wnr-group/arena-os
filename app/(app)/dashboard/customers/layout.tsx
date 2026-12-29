import { redirect } from 'next/navigation'
import { getActiveContext } from '@/lib/tenant/context'
import { canViewCustomers } from '@/lib/auth/roles'
import { CUSTOMER_FEATURES } from '@/lib/customers/features'
import { requireFeaturePage } from '@/lib/platform/entitlement-guard'

/**
 * Role guard for the whole /customers segment
 */
export default async function CustomersLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getActiveContext()
  if (ctx && !canViewCustomers(ctx.role)) redirect('/dashboard')
  if (ctx) await requireFeaturePage(ctx, CUSTOMER_FEATURES.basicList)
  return <>{children}</>
}
