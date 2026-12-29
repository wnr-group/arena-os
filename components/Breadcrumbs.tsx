'use client'

import { Fragment } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { breadcrumbsFor } from '@/lib/nav/tenant-nav'

/** Dashboard › Section › Page trail for the top bar, derived from the one nav config. */
export function Breadcrumbs() {
  const crumbs = breadcrumbsFor(usePathname())
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex flex-nowrap items-center gap-1.5 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          return (
            <Fragment key={`${c.label}-${i}`}>
              {i > 0 && <ChevronRight size={14} aria-hidden className="hidden shrink-0 text-muted-foreground sm:block" />}
              <li className={last ? 'min-w-0' : 'hidden sm:block'}>
                {c.href && !last ? (
                  <Link href={c.href} className="whitespace-nowrap text-muted-foreground transition-colors hover:text-primary">
                    {c.label}
                  </Link>
                ) : (
                  <span
                    aria-current={last ? 'page' : undefined}
                    className={last ? 'block truncate font-medium text-foreground' : 'whitespace-nowrap text-muted-foreground'}
                  >
                    {c.label}
                  </span>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
