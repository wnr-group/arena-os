'use client'

import { useLinkStatus } from 'next/link'
import { Loader2 } from 'lucide-react'

/** Spinner shown inside a <Link> while its page is loading — instant feedback on the click, before the page arrives. */
export function LinkPending() {
  const { pending } = useLinkStatus()
  return pending ? <Loader2 size={14} aria-label="Loading" className="ml-auto shrink-0 animate-spin" /> : null
}
