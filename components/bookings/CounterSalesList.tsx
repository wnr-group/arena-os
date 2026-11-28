'use client'

import { useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { formatMoney } from '@/lib/format'
import type { CounterSaleRow, CounterSalesCursor, CounterSalesPage } from '@/lib/orders/counter-data'
import { loadMoreCounterSales } from '@/lib/actions/counter-orders'
import { CounterSaleActions } from '@/components/bookings/CounterSaleActions'

const METHOD_LABEL: Record<string, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', online: 'Online', wallet: 'Wallet' }
const STATUS_STYLE: Record<CounterSaleRow['status'], string> = {
  paid: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  refunded: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  void: 'bg-destructive/10 text-destructive',
  rebill: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  cancelled: 'bg-muted text-muted-foreground',
}
const STATUS_LABEL: Record<CounterSaleRow['status'], string> = { paid: 'Paid', refunded: 'Refunded', void: 'Void', rebill: 'Voided · re-bill', cancelled: 'Cancelled' }

/**
 * Counter sales for the last few days. Cards on a phone, a table from md up — no
 * horizontal scroll at any width. Reprint opens the printable invoice; Correct
 * opens the refund → void → edit → re-bill dialog. The first page comes with the
 * server render; "Load more" fetches older sales so none is out of reach.
 */
export function CounterSalesList({
  branchId,
  initial,
  timeZone,
  currency,
  days,
  isManager,
}: {
  branchId: string
  initial: CounterSalesPage
  timeZone: string
  currency: string
  days: number
  isManager: boolean
}) {
  const [extra, setExtra] = useState<CounterSaleRow[]>([])
  // The server page and the loaded-older rows must stay contiguous. When a refresh changes the
  // page's head or its cursor (a new sale arrived, the last row slid past the page edge), drop
  // the older rows we loaded and let "Load older" start again from the new cursor.
  const pageSig = `${initial.rows[0]?.orderId ?? ''}|${initial.next ? JSON.stringify(initial.next) : ''}`
  const [seenSig, setSeenSig] = useState(pageSig)
  // undefined until "Load older" has run; until then the server's cursor wins, so a refresh that
  // brings in more sales (a new sale, a correction) still shows the button.
  const [loadedNext, setNext] = useState<CounterSalesCursor | null | undefined>(undefined)
  if (seenSig !== pageSig) {
    setSeenSig(pageSig)
    setExtra([])
    setNext(undefined)
  }
  const next = loadedNext === undefined ? initial.next : loadedNext
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  // The server render can refresh (after a correction); its rows win over any loaded copy of the same sale.
  const firstIds = new Set(initial.rows.map((r) => r.orderId))
  const sales = [...initial.rows, ...extra.filter((r) => !firstIds.has(r.orderId))]

  const when = (d: Date) =>
    new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d)
  const who = (s: CounterSaleRow) => s.customerName || s.customerPhone || 'Walk-in'

  function loadMore() {
    if (!next) return
    setError(null)
    start(async () => {
      const r = await loadMoreCounterSales({ branchId, days, after: next })
      if (r.error || !r.page) {
        setError(r.error ?? 'Could not load more sales.')
        return
      }
      setExtra((prev) => [...prev, ...r.page!.rows])
      setNext(r.page.next)
    })
  }

  return (
    <section className="mt-6" aria-labelledby="counter-sales-h">
      <h2 id="counter-sales-h" className="text-lg font-semibold">
        Counter sales <span className="text-sm font-normal text-muted-foreground">· last {days} days</span>
      </h2>
      {sales.length === 0 ? (
        <p className="mt-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No counter sales yet.</p>
      ) : (
        <>
          {/* phone / small tablet: one card per sale */}
          <ul className="mt-3 space-y-2 lg:hidden">
            {sales.map((s) => (
              <li key={s.orderId} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{who(s)}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {s.invoiceNumber ?? s.orderNumber} · {when(s.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold">{s.total ? formatMoney(s.total, currency) : '—'}</p>
                    <p className="text-sm text-muted-foreground">{s.method ? (METHOD_LABEL[s.method] ?? s.method) : '—'}</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <StatusPill status={s.status} />
                  <CounterSaleActions orderId={s.orderId} invoiceId={s.invoiceId} status={s.status} currency={currency} isManager={isManager} />
                </div>
              </li>
            ))}
          </ul>

          {/* lg and up: table (the Actions column needs the room beside the sidebar) */}
          <div className="mt-3 hidden overflow-x-auto rounded-lg border border-border lg:block">
            <table className="w-full min-w-[40rem] table-auto text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Bill</th>
                  <th className="px-3 py-2 font-semibold">Customer</th>
                  <th className="px-3 py-2 text-right font-semibold">Total</th>
                  <th className="px-3 py-2 font-semibold">Method</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sales.map((s) => (
                  <tr key={s.orderId}>
                    <td className="px-3 py-2">
                      <p className="truncate font-medium">{s.invoiceNumber ?? s.orderNumber}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {s.orderNumber} · {when(s.createdAt)}
                      </p>
                    </td>
                    <td className="truncate px-3 py-2">{who(s)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{s.total ? formatMoney(s.total, currency) : '—'}</td>
                    <td className="px-3 py-2">{s.method ? (METHOD_LABEL[s.method] ?? s.method) : '—'}</td>
                    <td className="px-3 py-2">
                      <StatusPill status={s.status} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end">
                        <CounterSaleActions orderId={s.orderId} invoiceId={s.invoiceId} status={s.status} currency={currency} isManager={isManager} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          {next && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={pending}
                className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60"
              >
                {pending && <Loader2 size={14} className="animate-spin" />}
                Load older sales
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function StatusPill({ status }: { status: CounterSaleRow['status'] }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
}
