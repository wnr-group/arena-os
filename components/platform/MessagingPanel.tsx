'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MessageSquare } from 'lucide-react'
import { PaginationBar } from '@/components/ui/PaginationBar'
import { newIdempotencyUuid } from '@/lib/utils/idempotency-key'
import {
  addMessagingCredits,
  adjustMessagingCredits,
  setPlatformMessaging,
} from '@/lib/actions/messaging-admin'

/**
 * Platform admin's messaging controls for one business (M42 #2): enable switch,
 * balance, add credits, manual correction, ledger and usage. Every action is
 * re-authorised server-side (requirePlatformAdmin); nothing here is a boundary.
 *
 * Each form holds one idempotency key until it succeeds, so a double click or a
 * retried request adds credits once.
 */

type LedgerRow = {
  id: string
  createdAt: Date
  kind: string
  credits: number
  rupeesReceived: string | null
  balanceAfter: number
  actorKind: string
  actorEmail: string | null
  note: string | null
}

const KIND_LABEL: Record<string, string> = {
  top_up: 'Top-up',
  adjustment: 'Correction',
  reserve: 'Message sent',
  release: 'Refunded',
}

const input = 'rounded-md border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring'
const button =
  'rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50'

export function MessagingPanel({
  tenantId,
  platformEnabled,
  ownerEnabled,
  balance,
  threshold,
  ledger,
  ledgerTotal,
  ledgerPage,
  ledgerPageSize,
  ledgerDefaultPageSize,
  usage,
  range,
}: {
  tenantId: string
  platformEnabled: boolean
  ownerEnabled: boolean
  balance: number
  threshold: number
  ledger: LedgerRow[]
  ledgerTotal: number
  ledgerPage: number
  ledgerPageSize: number
  ledgerDefaultPageSize: number
  usage: { sent: number; failed: number; skipped: number; credits: number }
  range: { from: string; to: string }
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [topUpKey, setTopUpKey] = useState(() => newIdempotencyUuid())
  const [credits, setCredits] = useState('')
  const [rupees, setRupees] = useState('')
  const [topUpNote, setTopUpNote] = useState('')

  const [adjustKey, setAdjustKey] = useState(() => newIdempotencyUuid())
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')

  function run(fn: () => Promise<{ error?: string; notice?: string }>, onOk?: () => void) {
    setError(null)
    setNotice(null)
    start(async () => {
      const res = await fn()
      if (res.error) setError(res.error)
      else {
        setNotice(res.notice ?? 'Saved.')
        onOk?.()
      }
      router.refresh()
    })
  }

  return (
    <section className="mt-8 rounded-2xl border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
      <h2 className="flex items-center gap-2 border-b px-5 py-3.5 text-sm font-bold tracking-tight">
        <MessageSquare size={15} className="text-primary" />
        Booking messages
      </h2>

      <div className="space-y-6 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-3xl font-semibold tabular-nums">{balance}</p>
            <p className="text-sm text-muted-foreground">
              credits · {balance < threshold ? 'below' : 'above'} the {threshold} warning level · owner switch is{' '}
              {ownerEnabled ? 'on' : 'off'}
            </p>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => setPlatformMessaging({ tenantId, enabled: !platformEnabled }))}
            className={platformEnabled ? 'rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted' : button}
          >
            {platformEnabled ? 'Disable messaging' : 'Enable messaging'}
          </button>
        </div>
        {!platformEnabled && (
          <p className="text-sm text-muted-foreground">
            Messaging is disabled: nothing is sent and the business cannot switch it on. Credits are kept.
          </p>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              run(
                () =>
                  addMessagingCredits({
                    tenantId,
                    credits: Number(credits),
                    rupeesReceived: Number(rupees),
                    note: topUpNote || undefined,
                    idempotencyKey: topUpKey,
                  }),
                () => {
                  setCredits('')
                  setRupees('')
                  setTopUpNote('')
                  setTopUpKey(newIdempotencyUuid())
                },
              )
            }}
          >
            <h3 className="text-sm font-semibold">Add credits</h3>
            <div className="flex gap-2">
              <input className={`${input} w-full`} inputMode="numeric" placeholder="Credits" aria-label="Credits to add"
                value={credits} onChange={(e) => setCredits(e.target.value)} required />
              <input className={`${input} w-full`} inputMode="decimal" placeholder="₹ received" aria-label="Rupees received"
                value={rupees} onChange={(e) => setRupees(e.target.value)} required />
            </div>
            <input className={`${input} w-full`} placeholder="Note (optional)" aria-label="Note"
              value={topUpNote} onChange={(e) => setTopUpNote(e.target.value)} />
            <button className={button} disabled={pending}>
              Add credits
            </button>
          </form>

          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              run(
                () => adjustMessagingCredits({ tenantId, credits: Number(delta), reason, idempotencyKey: adjustKey }),
                () => {
                  setDelta('')
                  setReason('')
                  setAdjustKey(newIdempotencyUuid())
                },
              )
            }}
          >
            <h3 className="text-sm font-semibold">Manual correction</h3>
            <input className={`${input} w-full`} inputMode="numeric" placeholder="+50 or -20 credits" aria-label="Credits to add or remove"
              value={delta} onChange={(e) => setDelta(e.target.value)} required />
            <input className={`${input} w-full`} placeholder="Reason (required)" aria-label="Reason"
              value={reason} onChange={(e) => setReason(e.target.value)} required />
            <button className={button} disabled={pending}>
              Apply correction
            </button>
          </form>
        </div>

        <div aria-live="polite" className="min-h-5 text-sm">
          {error && <p role="alert" className="text-destructive">{error}</p>}
          {!error && notice && <p className="text-success">{notice}</p>}
        </div>

        <div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <h3 className="mr-auto text-sm font-semibold">Usage</h3>
            <input type="date" name="from" defaultValue={range.from} className={input} aria-label="From" />
            <input type="date" name="to" defaultValue={range.to} className={input} aria-label="To" />
            <button className="rounded-lg border px-3 py-2 text-sm hover:bg-muted">Show</button>
          </form>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              ['Sent', usage.sent],
              ['Failed', usage.failed],
              ['Skipped', usage.skipped],
              ['Credits charged', usage.credits],
            ].map(([label, n]) => (
              <div key={label} className="rounded-lg border p-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div id="ledger" className="scroll-mt-20">
          <h3 className="text-sm font-semibold">Ledger</h3>
          {ledger.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No credit activity yet.</p>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/60 text-left text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-bold">When</th>
                    <th className="px-4 py-3 font-bold">What</th>
                    <th className="px-4 py-3 text-right font-bold">Credits</th>
                    <th className="px-4 py-3 text-right font-bold">₹ received</th>
                    <th className="px-4 py-3 text-right font-bold">Balance</th>
                    <th className="px-4 py-3 font-bold">By · note</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(r.createdAt)}
                      </td>
                      <td className="px-3 py-2">{KIND_LABEL[r.kind] ?? r.kind}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.credits > 0 ? `+${r.credits}` : r.credits}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.rupeesReceived ?? '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.balanceAfter}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {r.actorKind === 'system' ? 'System' : r.actorEmail}
                        {r.note ? ` · ${r.note}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <PaginationBar
                page={ledgerPage}
                pageSize={ledgerPageSize}
                total={ledgerTotal}
                label="Ledger"
                basePath={`/admin/companies/${tenantId}`}
                query={{ from: range.from, to: range.to }}
                defaultPageSize={ledgerDefaultPageSize}
                hash="ledger"
                className="border-t bg-muted/30 px-4 py-3"
              />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
