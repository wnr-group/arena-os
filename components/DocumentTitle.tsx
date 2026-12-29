'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { breadcrumbsFor } from '@/lib/nav/tenant-nav'

/**
 * Sets the browser tab title to "Page · Section | Business" (no platform name), derived from the
 * same nav config as the breadcrumbs, so every dashboard page is titled without
 * each page declaring metadata. Renders nothing.
 */
export function DocumentTitle({ tenantName }: { tenantName: string }) {
  const pathname = usePathname()
  useEffect(() => {
    // Crumbs are Dashboard › Group › [Section ›] Page, so skip the root and the
    // sidebar group: the page first, then its section/parent when it has one.
    const labels = breadcrumbsFor(pathname).map((c) => c.label)
    const parts = [...new Set(labels.length > 3 ? labels.slice(-2).reverse() : labels.slice(-1))]
    document.title = [parts.join(' · '), tenantName].filter(Boolean).join(' | ')
  }, [pathname, tenantName])
  return null
}
