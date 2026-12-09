'use client'

import { useLinkStatus } from 'next/link'

/**
 * Shown inside a <Link> while its page is loading — a soft pulsing dot rather
 * than a spinner, so the nav stays calm. The page-level feedback is the
 * top progress bar (NavProgress) plus the route's skeleton.
 */
export function LinkPending() {
  const { pending } = useLinkStatus()
  return pending ? (
    <span aria-label="Loading" role="status" className="relative ml-auto flex size-2 shrink-0">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" />
      <span className="relative inline-flex size-2 rounded-full bg-current" />
    </span>
  ) : null
}
