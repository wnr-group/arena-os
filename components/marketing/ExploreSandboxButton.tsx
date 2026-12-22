'use client'

import { Play } from 'lucide-react'

/** Fired by the hero button; the POS carousel listens for it (see PosCarousel). */
export const EXPLORE_SANDBOX_EVENT = 'arena:explore-sandbox'

export function ExploreSandboxButton({ className }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(EXPLORE_SANDBOX_EVENT))} className={className}>
      <Play size={15} className="shrink-0 fill-current" />
      Explore Live Sandbox
    </button>
  )
}
