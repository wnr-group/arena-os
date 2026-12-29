'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronRight } from 'lucide-react'

const LABELS: Record<string, string> = {
  companies: 'Companies',
  plans: 'Plans',
  revenue: 'Revenue',
  billing: 'Billing',
  messaging: 'Messaging',
  'demo-bookings': 'Demo Bookings',
  'demo-calendar': 'Demo Calendar',
  'demo-availability': 'Availability Settings',
}

/** "Platform › Revenue › Details" from the URL. Dynamic ids read as "Details". */
export function Breadcrumbs() {
  const pathname = usePathname()
  const segs = pathname.split('/').filter(Boolean).slice(1) // drop "admin"
  const crumbs = [{ href: '/admin', label: 'Platform' }]
  let href = '/admin'
  if (segs.length === 0) crumbs.push({ href: '/admin', label: 'Companies' })
  for (const seg of segs) {
    href += `/${seg}`
    crumbs.push({ href, label: LABELS[seg] ?? 'Details' })
  }
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          return (
            <li key={`${c.href}-${i}`} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight size={14} aria-hidden className="shrink-0 text-subtle-foreground" />}
              {last ? (
                <span aria-current="page" className="truncate font-semibold text-foreground">
                  {c.label}
                </span>
              ) : (
                <Link href={c.href} className="truncate text-muted-foreground transition-colors hover:text-foreground">
                  {c.label}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
