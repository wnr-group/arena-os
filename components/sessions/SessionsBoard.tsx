'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { EmptyState } from '@/components/ui/EmptyState'
import { useRouter } from 'next/navigation'
import { AlarmClock, AlarmClockOff, BellRing, Clock, Loader2, ReceiptText, RefreshCw, RotateCcw, Timer } from 'lucide-react'
import { toast } from 'sonner'
import { previewWalkinCheckout, reopenWalkin } from '@/lib/actions/bookings'
import { formatCountdown } from '@/lib/booking/countdown'
import { formatMoney, timeInZone } from '@/lib/format'
import { WalkinCheckoutDialog } from '@/components/bookings/WalkinCheckoutDialog'
import { TimedWalkinDialog } from '@/components/bookings/TimedWalkinDialog'

export type SessionRow = {
  bookingId: string
  bookingNumber: string
  customerName: string | null
  customerPhone: string | null
  resourceName: string
  resourceTypeName: string
  startsAt: string
  /** Null for a still-running open tab; the committed end (extensions
   *  included) for a timed session. */
  endsAt: string | null
  billingMode: 'open_tab' | 'timed'
  /** '0.00' until checkout prices the session. */
  slotTotal: string
  rateApplied: string
  /** M21 per-head #4: 'per_resource'/null (default) or 'per_head' — gates
   *  the checkout/timed dialogs' Players control. */
  pricingMode: string | null
  headCount: number | null
  minPlayers: number
  extraPlayerRateApplied: string | null
  includedPlayers: number
  /** Minutes before endsAt the heads-up fires — bookings.warning_minutes,
   *  per booking, not a hardcoded constant. */
  warningMinutes: number
  /** M25 #2: false once a live (non-void) invoice exists — gates the
   *  "Reopen tab" action, which reopenWalkinCore refuses server-side
   *  anyway; this just keeps staff from hitting that error needlessly. */
  hasLiveBill: boolean
  /** M26 #5: cash collected before this walk-in started (M26 #1/#4) —
   *  '0.00' for every non-gaming_cafe tenant and every walk-in with nothing
   *  collected upfront, which keeps the live "Partially paid" indicator
   *  below a no-op for both. */
  advancePaid: string
  /** Set when the system auto-close sweep ended this tab (see walkin.auto_closed). */
  autoClosed: { endsAt: string; limitMinutes: number | null; atClosing: boolean } | null
}

/** Heads-up fires once per session `warningMinutes` out from its committed
 *  end; the alarm itself (banner) fires once at zero and then just stays
 *  true until the operator handles it (extend resets both, checkout clears
 *  them). */
type AlarmState = { headsUp: boolean; alarmed: boolean }

const REFRESH_INTERVAL_MS = 60_000

/**
 * The live walk-in sessions board (M21 #6) — a card per active walk-in with
 * a live countdown/elapsed readout, a running total, and Extend/Checkout.
 * Owns the time's-up VISUALS for TIMED sessions — the per-card red styling
 * and the persistent banner (open tabs have no committed end, so nothing to
 * alarm on — they just show elapsed time). The alarm SOUND itself lives in
 * the top bar (TopBarActions) instead, polling independently so it fires
 * from anywhere in the app, not only while this page happens to be open.
 *
 * Everything here is derived, every tick, from `committed_end_at`/`starts_at`
 * strings the server sent down — there is no persisted client-side timer
 * state. That is what makes "closing every board tab never mis-bills, and
 * reopening recomputes from the server" true for free: a reload just re-runs
 * the same math against fresh props, and the actual money (extendWalkin/
 * checkoutWalkin) only ever gets written server-side, gated exactly like it
 * would be from the Bookings page's own Active Walk-ins panel.
 *
 * Client-side only for v1, per the design doc: a periodic router.refresh()
 * (REFRESH_INTERVAL_MS) is the only "sync" this has — no push/realtime.
 * Upgrading to server-pushed updates (M10) means replacing that poll with a
 * subscription that calls the same setSessions state setter; nothing about
 * the alarm logic, the dialogs, or the billing actions would need to change.
 */
export function SessionsBoard({
  branchName,
  timeZone,
  currency,
  sessions: initialSessions,
}: {
  branchName: string
  timeZone: string
  currency: string
  sessions: SessionRow[]
}) {
  const router = useRouter()
  const [sessions, setSessions] = useState(initialSessions)
  useEffect(() => setSessions(initialSessions), [initialSessions])

  // router.refresh() re-runs the server page, whose listActiveWalkins() runs the
  // overdue walk-in sweep — so this poll is a real server-side trigger, not just
  // a UI refresh. One refresh at a time, none while the tab is hidden (the
  // top-bar poll still runs the sweep), and one as soon as the tab is visible.
  // isPending stays true until the refreshed server render lands, so it is the
  // in-flight signal; mirrored into a ref so the interval reads the live value.
  const [refreshPending, startRefresh] = useTransition()
  const refreshing = useRef(false)
  refreshing.current = refreshPending
  useEffect(() => {
    function refresh() {
      if (document.hidden || refreshing.current) return
      startRefresh(() => router.refresh())
    }
    const id = setInterval(refresh, REFRESH_INTERVAL_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [router])

  // Starts null (not Date.now()) on purpose: a 'use client' component is
  // still server-rendered for the initial HTML, and initializing this with
  // Date.now() would bake in the SERVER's instant — a different real-world
  // moment than the CLIENT's first render a beat later — producing a
  // guaranteed hydration mismatch on every countdown/elapsed string on the
  // board. Setting the real clock only inside an effect (client-only, after
  // hydration already matched null on both sides) avoids that; every
  // consumer below treats null as "not mounted yet" and renders a neutral
  // placeholder instead of computing from it.
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(id)
  }, [])

  // ── alarm state, per booking ────────────────────────────────────────────
  // Sound lives in the top bar now (TopBarActions) — it polls independently
  // and fires from anywhere in the app, not just while this page is open.
  // This board keeps its own countdown/heads-up/banner purely as visuals,
  // so the two can never double-fire the same beep while both are mounted.
  const [alarms, setAlarms] = useState<Record<string, AlarmState>>({})
  const resetAlarm = useCallback((bookingId: string) => {
    setAlarms((prev) => ({ ...prev, [bookingId]: { headsUp: false, alarmed: false } }))
  }, [])
  const clearAlarm = useCallback((bookingId: string) => {
    setAlarms((prev) => {
      if (!(bookingId in prev)) return prev
      const next = { ...prev }
      delete next[bookingId]
      return next
    })
  }, [])

  // One effect, ticking off `now`, decides whether each timed session needs
  // its heads-up or its alarm raised — the single place either ever fires,
  // so each can only ever happen once per arm (extend re-arms by resetting
  // the flags above).
  useEffect(() => {
    if (now === null) return
    for (const s of sessions) {
      if (s.billingMode !== 'timed' || !s.endsAt || isCheckedOut(s)) continue
      const remaining = new Date(s.endsAt).getTime() - now
      const headsUpMs = s.warningMinutes * 60_000
      setAlarms((prev) => {
        const state = prev[s.bookingId] ?? { headsUp: false, alarmed: false }
        if (remaining <= 0 && !state.alarmed) {
          return { ...prev, [s.bookingId]: { headsUp: true, alarmed: true } }
        }
        if (remaining > 0 && remaining <= headsUpMs && !state.headsUp) {
          return { ...prev, [s.bookingId]: { ...state, headsUp: true } }
        }
        return prev
      })
    }
  }, [now, sessions])

  const alarmedSessions = useMemo(
    () => sessions.filter((s) => alarms[s.bookingId]?.alarmed && !isCheckedOut(s)),
    [sessions, alarms],
  )

  const [checkoutTarget, setCheckoutTarget] = useState<SessionRow | null>(null)
  const [timedTarget, setTimedTarget] = useState<SessionRow | null>(null)

  function openManage(s: SessionRow) {
    if (s.billingMode === 'open_tab') setCheckoutTarget(s)
    else setTimedTarget(s)
  }

  // M25 #2: reopen an accidentally checked-out walk-in — same "action ->
  // toast -> refresh" shape WalkinCheckoutDialog/TimedWalkinDialog already
  // use, just inline here since there's no dialog to confirm through.
  const [reopeningId, setReopeningId] = useState<string | null>(null)
  const [reopenPending, startReopen] = useTransition()
  function handleReopen(s: SessionRow) {
    setReopeningId(s.bookingId)
    startReopen(async () => {
      const r = await reopenWalkin(s.bookingId)
      setReopeningId(null)
      if (r.error) {
        toast.error(r.error)
        return
      }
      toast.success(`${s.resourceName}'s tab reopened.`)
      router.refresh()
    })
  }

  return (
    <div className="px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <AlarmClock size={22} /> Sessions
          </h1>
          <p className="text-sm text-muted-foreground">{branchName} · live walk-ins</p>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Customers currently playing or using a resource. Watch the timers, then check out when they finish to produce the bill.</p>
        </div>
        <button
          onClick={() => router.refresh()}
          className="inline-flex items-center gap-1.5 rounded-md border border-transparent bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/70"
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {/* persistent time's-up banner — stays until each session is extended or checked out */}
      {alarmedSessions.length > 0 && (
        <div className="mt-4 space-y-2">
          {alarmedSessions.map((s) => (
            <div
              key={s.bookingId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <BellRing size={16} className="animate-pulse" />
                Time&apos;s up — {s.resourceName} ({s.customerName || s.customerPhone || 'Walk-in'})
              </span>
              <button
                onClick={() => openManage(s)}
                className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-white transition hover:opacity-90"
              >
                Extend / check out
              </button>
            </div>
          ))}
        </div>
      )}

      {sessions.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={AlarmClock}
            title="No active walk-ins right now"
            description="When you start a walk-in session from the Bookings page, it appears here with a live timer."
          />
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sessions.map((s) => (
            <SessionCard
              key={s.bookingId}
              session={s}
              now={now}
              timeZone={timeZone}
              currency={currency}
              alarmed={Boolean(alarms[s.bookingId]?.alarmed)}
              headsUp={Boolean(alarms[s.bookingId]?.headsUp) && !alarms[s.bookingId]?.alarmed}
              onManage={() => openManage(s)}
              onReopen={() => handleReopen(s)}
              reopening={reopenPending && reopeningId === s.bookingId}
            />
          ))}
        </div>
      )}

      {checkoutTarget && (
        <WalkinCheckoutDialog
          booking={checkoutTarget}
          timeZone={timeZone}
          currency={currency}
          onClose={() => setCheckoutTarget(null)}
        />
      )}
      {timedTarget && timedTarget.endsAt && (
        <TimedWalkinDialog
          booking={{ ...timedTarget, committedEndAt: timedTarget.endsAt }}
          timeZone={timeZone}
          currency={currency}
          onClose={() => {
            // Whether this was an extend (re-arm) or a checkout (resolved),
            // the old alarm no longer applies to whatever's true now — a
            // fresh reload of this exact math (via router.refresh below)
            // will re-raise it if it's still genuinely overdue.
            resetAlarm(timedTarget.bookingId)
            clearAlarm(timedTarget.bookingId)
            setTimedTarget(null)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}

function formatAutoCloseLimit(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`
}

function isCheckedOut(s: SessionRow): boolean {
  return s.billingMode === 'open_tab' ? s.endsAt !== null : Number(s.slotTotal) > 0
}

function SessionCard({
  session: s,
  now,
  timeZone,
  currency,
  alarmed,
  headsUp,
  onManage,
  onReopen,
  reopening,
}: {
  session: SessionRow
  /** Null until mounted — see SessionsBoard's own doc comment on why `now`
   *  starts null rather than Date.now(). */
  now: number | null
  timeZone: string
  currency: string
  alarmed: boolean
  /** Inside the warning_minutes window but not yet overdue — a softer,
   *  amber cue distinct from the red "time's up" state. */
  headsUp: boolean
  onManage: () => void
  /** M25 #2 */
  onReopen: () => void
  reopening: boolean
}) {
  const checkedOut = isCheckedOut(s)
  const [runningTotal, setRunningTotal] = useState<number | null>(checkedOut ? Number(s.slotTotal) : null)

  // Re-priced periodically while the session is still live — the same
  // previewWalkinCheckout call the checkout dialogs themselves use, so the
  // "running total" shown here is never a client-side approximation that
  // could disagree with what actually gets billed.
  useEffect(() => {
    if (checkedOut) {
      setRunningTotal(Number(s.slotTotal))
      return
    }
    if (now === null) return
    let cancelled = false
    previewWalkinCheckout({ bookingId: s.bookingId }).then((r) => {
      if (!cancelled && r.total !== undefined) setRunningTotal(r.total)
    })
    return () => {
      cancelled = true
    }
    // Ticks with the shared 1s clock, but only actually refetches every ~20s
    // via the modulo below — a per-second server round trip per card would
    // be wasteful for a number that only matters to the nearest few rupees.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.bookingId, checkedOut, now === null ? null : Math.floor(now / 20_000)])

  const elapsedOrCountdown =
    now === null
      ? { text: '—', overdue: false }
      : s.billingMode === 'timed' && s.endsAt && !checkedOut
        ? formatCountdown(s.endsAt, now)
        : { text: elapsedText(s.startsAt, now), overdue: false }

  return (
    <div
      className={`rounded-xl border p-4 shadow-sm transition ${
        alarmed
          ? 'border-destructive/50 bg-destructive/5'
          : headsUp
            ? 'border-amber-500/50 bg-amber-500/5'
            : 'border-border bg-card'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{s.resourceName}</p>
          <p className="truncate text-xs text-muted-foreground">{s.resourceTypeName}</p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            s.billingMode === 'timed' ? 'bg-primary/10 text-primary' : 'bg-accent text-accent-foreground'
          }`}
        >
          {s.billingMode === 'timed' ? <Timer size={11} /> : <Clock size={11} />}
          {s.billingMode === 'timed' ? 'Timed' : 'Open tab'}
        </span>
      </div>

      <p className="mt-2 truncate text-sm text-foreground">{s.customerName || s.customerPhone || 'Walk-in'}</p>
      <p className="text-xs text-muted-foreground">Started {timeInZone(s.startsAt, timeZone)}</p>

      <div
        className={`mt-3 flex items-center justify-between rounded-lg border px-3 py-2 ${
          elapsedOrCountdown.overdue ? 'border-destructive/40 bg-destructive/10' : 'border-border bg-accent/40'
        }`}
      >
        <span
          className={`flex items-center gap-1.5 text-sm font-semibold ${
            elapsedOrCountdown.overdue ? 'text-destructive' : 'text-foreground'
          }`}
        >
          <Clock size={14} /> {checkedOut ? 'Checked out' : elapsedOrCountdown.text}
        </span>
        {s.billingMode === 'timed' && s.endsAt && !checkedOut && (
          <span className="text-xs text-muted-foreground">Ends {timeInZone(s.endsAt, timeZone)}</span>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{checkedOut ? 'Billed' : 'Running total'}</span>
        <span className="text-base font-bold tabular-nums text-foreground">
          {runningTotal === null ? '—' : formatMoney(runningTotal, currency)}
        </span>
      </div>

      {/* M26 #5: live, pre-bill "Partially paid" signal — a gaming-cafe
          walk-in whose running estimate (the same previewWalkinCheckout call
          above, never a client-side approximation) has outgrown the cash
          collected upfront. Only while still active and unbilled: hasLiveBill
          means the real ledger-driven badge exists elsewhere (BookingsView)
          and this must defer to it rather than show a second, possibly
          disagreeing signal. advancePaid is 0 for every non-gaming_cafe
          tenant (server-refused at walk-in start), so this is already a
          no-op there. */}
      {!checkedOut && !s.hasLiveBill && Number(s.advancePaid) > 0 && runningTotal !== null && runningTotal > Number(s.advancePaid) && (
        <div className="mt-2 flex items-center justify-between rounded-lg bg-amber-500/10 px-3 py-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-white">
            Partially paid
          </span>
          <span className="text-xs text-amber-700 dark:text-amber-400">
            {formatMoney(runningTotal - Number(s.advancePaid), currency)} more than collected
          </span>
        </div>
      )}

      {checkedOut && s.autoClosed && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400">
          <AlarmClockOff size={13} className="mt-0.5 shrink-0" />
          <span>
            Auto-closed at {timeInZone(s.autoClosed.endsAt, timeZone)} by the{' '}
            {s.autoClosed.limitMinutes !== null && !s.autoClosed.atClosing
              ? `"close after ${formatAutoCloseLimit(s.autoClosed.limitMinutes)}"`
              : s.autoClosed.limitMinutes === null
                ? '"close at closing time"'
                : '"close after a set time / at closing time"'}{' '}
            rule. Billed up to then.
          </span>
        </p>
      )}

      {checkedOut ? (
        <div className="mt-3 flex items-center gap-2">
          <a
            href={`/dashboard/pos/${s.bookingId}`}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
          >
            <ReceiptText size={15} /> Pay
          </a>
          {/* M25 #2: checked out but not yet billed — undo an accidental
              checkout. Hidden once a live bill exists (hasLiveBill), same as
              the Pay link's own presumption that there's something to pay
              for; reopenWalkinCore re-checks server-side regardless. */}
          {!s.hasLiveBill && (
            <button
              onClick={onReopen}
              disabled={reopening}
              title="Reopen tab"
              aria-label="Reopen tab"
              className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              {reopening ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />}
            </button>
          )}
        </div>
      ) : (
        <button
          onClick={onManage}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
        >
          {s.billingMode === 'open_tab' ? (
            <>
              <ReceiptText size={15} /> Close tab
            </>
          ) : (
            <>
              <Timer size={15} /> Extend / check out
            </>
          )}
        </button>
      )}
    </div>
  )
}

/** "1h 12m" elapsed since `startIso` — same clock/hour shape formatCountdown
 *  uses, just counting up instead of down (an open tab has nothing to count
 *  down to). */
function elapsedText(startIso: string, nowMs: number): string {
  const totalMin = Math.max(0, Math.round((nowMs - new Date(startIso).getTime()) / 60_000))
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return h > 0 ? `${h}h ${m}m elapsed` : `${m}m elapsed`
}
