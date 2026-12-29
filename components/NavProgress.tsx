'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'

/**
 * A slim brand-coloured progress bar across the top of the content column.
 * It starts the moment an in-app link is clicked and completes when the new
 * route's pathname lands — instant feedback while the page's loading.tsx
 * skeleton fills the content area. Replaces the per-link spinners.
 */
export function NavProgress() {
  const pathname = usePathname()
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle')
  const [width, setWidth] = useState(0)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const tick = useRef<ReturnType<typeof setInterval> | null>(null)

  function clearAll() {
    timers.current.forEach(clearTimeout)
    timers.current = []
    if (tick.current) clearInterval(tick.current)
    tick.current = null
  }

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a')
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      clearAll()
      setPhase('running')
      setWidth(8)
      // Ease toward 90% and wait there — never claims to be finished early.
      tick.current = setInterval(() => setWidth((w) => w + (90 - w) * 0.12), 200)
    }
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('click', onClick)
      clearAll()
    }
  }, [])

  useEffect(() => {
    // Route changed — finish the bar, then fade it out.
    if (phase !== 'running') return
    clearAll()
    setWidth(100)
    setPhase('done')
    timers.current.push(setTimeout(() => setPhase('idle'), 350))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  if (phase === 'idle') return null
  return (
    <div
      aria-hidden
      className="no-print pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 transition-opacity duration-300"
      style={{ opacity: phase === 'done' ? 0 : 1 }}
    >
      <div
        className="h-full rounded-r-full bg-primary shadow-[0_0_10px_var(--primary)] transition-[width] duration-200 ease-out"
        style={{ width: `${width}%` }}
      />
    </div>
  )
}
