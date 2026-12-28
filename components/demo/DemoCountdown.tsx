'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Timer } from 'lucide-react'
import { getDemoClock } from '@/lib/actions/demo'
import { formatRemaining } from '@/lib/demo/clock'
import { cn } from '@/lib/utils/cn'

/**
 * The remaining-time pill in the dashboard's top bar.
 *
 * ── The server owns the clock; this only displays it ────────────────────────
 * `initialRemainingMs` was measured by the server against the database clock at render time. From there the
 * browser counts down using performance.now() — a monotonic clock that ignores the device's wall-clock settings,
 * so changing the system time (or a wrong one) cannot add or remove time. Every 30 seconds, and whenever the tab
 * becomes visible again, it re-asks the server (getDemoClock) and snaps to that answer, so drift, a sleeping
 * laptop or a throttled background tab can never leave it more than seconds out.
 *
 * At zero it does NOT decide anything itself: it asks the server and refreshes the route, and the layout — which
 * renders from the server's verdict — swaps in the upgrade screen. Refreshing, logging out and in, or opening
 * another browser simply shows whatever the server's stored clock says.
 */
export function DemoCountdown({ initialRemainingMs }: { initialRemainingMs: number }) {
  const router = useRouter()
  // remaining = baseMs - (performance.now() - baseAt)
  const base = useRef({ ms: initialRemainingMs, at: typeof performance === 'undefined' ? 0 : performance.now() })
  const [remaining, setRemaining] = useState(initialRemainingMs)
  const expiredHandled = useRef(false)

  const resync = useCallback(async () => {
    try {
      const clock = await getDemoClock()
      if (clock.status === 'active') {
        base.current = { ms: clock.remainingMs, at: performance.now() }
        setRemaining(clock.remainingMs)
      } else {
        // Locked, or no longer a demo (paid for): either way the layout must re-render.
        router.refresh()
      }
    } catch {
      // Offline or a transient failure: keep counting; the next tick tries again.
    }
  }, [router])

  // A new server render (after router.refresh or navigation back) hands over a fresh measurement.
  useEffect(() => {
    base.current = { ms: initialRemainingMs, at: performance.now() }
    setRemaining(initialRemainingMs)
    expiredHandled.current = false
  }, [initialRemainingMs])

  useEffect(() => {
    const tick = setInterval(() => {
      const left = base.current.ms - (performance.now() - base.current.at)
      setRemaining(left)
      if (left <= 0 && !expiredHandled.current) {
        expiredHandled.current = true
        void resync()
      }
    }, 250)
    const poll = setInterval(() => void resync(), 30_000)
    const onVisible = () => document.visibilityState === 'visible' && void resync()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [resync])

  const urgent = remaining <= 2 * 60_000
  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={`Free demo: ${formatRemaining(remaining)} remaining`}
      className={cn(
        'flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums',
        urgent ? 'border-destructive/40 bg-destructive/10 text-destructive' : 'border-primary/30 bg-accent text-primary',
      )}
    >
      <Timer size={14} aria-hidden />
      <span className="hidden sm:inline">Free demo</span>
      <span>{formatRemaining(remaining)} left</span>
      {/* Plain anchor: the billing page must load with a fresh layout, never a soft navigation into a stale one. */}
      <a href="/dashboard/settings/billing" className="hidden underline-offset-2 hover:underline md:inline">
        Choose a plan
      </a>
    </div>
  )
}
