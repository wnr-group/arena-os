import { Building2, CreditCard, Layers, LineChart, MessageSquare, type LucideIcon } from 'lucide-react'

export type NavItem = {
  href: string
  label: string
  icon: LucideIcon
  /** Extra path prefixes that also mark this item active (detail pages). */
  also?: string[]
}

export type NavGroup = { label: string; items: NavItem[] }

/**
 * The platform admin's navigation. Two distinct money surfaces, deliberately
 * named apart: "Revenue" is what businesses pay Arena OS (AROS-114), "Billing"
 * is the platform's own Razorpay account and GST letterhead (M16 #3/#4).
 */
export const PLATFORM_NAV: NavGroup[] = [
  {
    label: 'Platform',
    items: [
      { href: '/admin', label: 'Companies', icon: Building2, also: ['/admin/companies'] },
      { href: '/admin/plans', label: 'Plans', icon: Layers },
    ],
  },
  {
    label: 'Finance',
    items: [
      { href: '/admin/revenue', label: 'Revenue', icon: LineChart },
      { href: '/admin/billing', label: 'Billing', icon: CreditCard },
    ],
  },
  {
    label: 'Engagement',
    items: [{ href: '/admin/messaging', label: 'Messaging', icon: MessageSquare }],
  },
]

export function isActive(pathname: string, item: NavItem): boolean {
  if (item.href === '/admin') return pathname === '/admin' || (item.also ?? []).some((p) => pathname.startsWith(p))
  return pathname === item.href || pathname.startsWith(`${item.href}/`)
}
