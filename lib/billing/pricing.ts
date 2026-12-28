/**
 * Pricing & GST — what a bill actually costs.
 */
/** Significant digits kept before rounding, enough to strip IEEE-754 noise. */
const PRECISION_DIGITS = 12

/** Round to 2 decimal places (whole paise), stripping IEEE-754 float noise first. */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0
  const scaled = Number((value * 100).toPrecision(PRECISION_DIGITS))
  const rounded = scaled < 0 ? -Math.floor(-scaled + 0.5) : Math.floor(scaled + 0.5)
  // `|| 0` normalises -0 to 0 so a zero total never prints as "-0.00".
  return rounded / 100 || 0
}

/** A caller-supplied number that must not be allowed to poison the arithmetic. */
function finite(value: number): number {
  return Number.isFinite(value) ? value : 0
}

/**
 * Money as whole paise.
 *
 * Every financial comparison in the codebase goes through this: floats that
 * look equal (800 vs 799.9999999999999) compare wrong, and `>=` on rupees is
 * exactly the bug that lets an invoice be overpaid by a hundredth of a paisa.
 * round2() first, then scale to an integer, and compare integers.
 *
 * Lives HERE, in the dependency-free money module, rather than in ./payments —
 * it is pure arithmetic that several modules need, and keeping it in payments
 * forced a circular import (payments → loyalty → payments). ./payments still
 * re-exports it, so every existing import site is unchanged.
 */
export function paise(amount: number): number {
  return Math.round(round2(amount) * 100)
}

/** Clamp to zero. Used wherever a negative would produce a negative total. */
function atLeastZero(value: number): number {
  return value > 0 ? value : 0
}

// ── types ────────────────────────────────────────────────────────────────────

export type BillLine = {
  description: string
  kind: 'booking' | 'food' | 'membership' | 'adjustment' | 'wallet_topup' | 'service_charge' | 'addon' | 'delivery'
  sourceId?: string
  qty: number
  unitPrice: number
  taxPercent: number
}

/**
 * A discount that may only reduce the lines `appliesTo` accepts — used when a
 * manual session charge (M45) has replaced the session lines, which are then
 * final: membership % and promo come off food and add-ons ONLY, and are
 * allocated across tax groups by those lines' own value, never the session's.
 */
export type ScopedDiscount = {
  amount: number
  appliesTo: (line: BillLine) => boolean
}

/**
 * Largest session charge that may be keyed in (rupees, before tax): one crore.
 * Far past any real session, and well inside numeric(10,2) and the integer-paise
 * arithmetic, so a typo or a hand-edited URL is refused with a message instead of
 * overflowing the invoice columns.
 */
export const SESSION_OVERRIDE_MAX = 10_000_000

/** The lines a membership/promo discount may still reduce once the session charge is overridden. */
export const isDiscountableWhenSessionOverridden = (line: BillLine): boolean => line.kind !== 'booking'

export type PricingInput = {
  lines: BillLine[]
  /** General discount: spread over every line, pro-rata. Typed discount, loyalty, comp. */
  discount?: number
  /** Taken off the eligible lines only, BEFORE `discount` is spread over what remains. */
  scopedDiscount?: ScopedDiscount
}

export type PricedItem = BillLine & {
  lineTotal: number
}

export type PricingResult = {
  subtotal: number
  discount: number
  taxableValue: number
  taxBreakup: {
    percent: number
    cgst: number
    sgst: number
  }[]
  taxTotal: number
  total: number
  items: PricedItem[]
}

/**
 * One tax-rate group's full breakdown — the richer, internal-use shape
 * `priceBill` computes on its way to the public `taxBreakup` (which only
 * exposes `percent`/`cgst`/`sgst`). Exported so bill-splitting (M18 #2) can
 * read the same subtotal/discount/tax figures `priceBill` already derived,
 * instead of re-deriving them a second, potentially divergent way.
 */
export type TaxGroup = {
  percent: number
  subtotal: number
  discount: number
  taxable: number
  tax: number
  cgst: number
  sgst: number
}

/**
 * Group already-priced items by tax rate and allocate `discount` across the
 * groups pro-rata by cumulative subtotal — the exact computation `priceBill`
 * needs for its own `taxBreakup`/`taxTotal`, factored out so a caller that
 * already HAS a `PricingResult` (bill-splitting) can rebuild the same
 * per-group figures deterministically, without re-pricing a single line.
 * Calling this twice with the same `(items, discount)` always reproduces
 * identical groups — it is a pure function of already-rounded inputs.
 */
export function groupByTaxRate(
  items: PricedItem[],
  discount: number,
  scoped?: { amount: number; eligible: (item: PricedItem) => boolean },
): TaxGroup[] {
  // Group by distinct rate. The percent is rounded first, so 18 and
  // 18.000000000000004 are the same group and no rate can appear twice.
  // Insertion order is irrelevant: the groups are sorted by percent below.
  const groups = new Map<number, number>()
  const eligibleGroups = new Map<number, number>()
  for (const item of items) {
    groups.set(item.taxPercent, round2((groups.get(item.taxPercent) ?? 0) + item.lineTotal))
    if (scoped?.eligible(item)) {
      eligibleGroups.set(item.taxPercent, round2((eligibleGroups.get(item.taxPercent) ?? 0) + item.lineTotal))
    }
  }
  const percents = [...groups.keys()].sort((a, b) => a - b)

  const subtotal = round2([...groups.values()].reduce((sum, v) => sum + v, 0))

  // The scoped discount is allocated first, across the groups by their
  // ELIGIBLE value only (same telescoping as below, so it sums exactly), and
  // never exceeds that value. The general discount is then spread by what each
  // group has LEFT, so no group is ever discounted below zero and the whole
  // thing still sums to `discount`. With no scoped discount, `room` equals the
  // group subtotal and this is exactly the original pro-rata allocation.
  const eligibleSubtotal = round2([...eligibleGroups.values()].reduce((sum, v) => sum + v, 0))
  const scopedTotal = scoped ? Math.min(round2(atLeastZero(finite(scoped.amount))), eligibleSubtotal) : 0
  const scopedByGroup = new Map<number, number>()
  {
    let cumulativeEligible = 0
    let allocated = 0
    for (const percent of percents) {
      cumulativeEligible = round2(cumulativeEligible + (eligibleGroups.get(percent) ?? 0))
      const cumulative = eligibleSubtotal > 0 ? round2((scopedTotal * cumulativeEligible) / eligibleSubtotal) : 0
      scopedByGroup.set(percent, round2(cumulative - allocated))
      allocated = cumulative
    }
  }
  const roomTotal = round2(subtotal - scopedTotal)
  const generalDiscount = Math.min(round2(atLeastZero(finite(discount))), roomTotal)

  const result: TaxGroup[] = []
  let cumulativeRoom = 0
  let allocatedDiscount = 0

  for (const percent of percents) {
    const groupSubtotal = groups.get(percent) ?? 0
    const scopedShare = scopedByGroup.get(percent) ?? 0
    cumulativeRoom = round2(cumulativeRoom + round2(groupSubtotal - scopedShare))

    // roomTotal === 0 only when nothing is left to discount (every line zero,
    // or the scoped discount took it all) — the ratio is undefined, allocate nothing.
    const cumulativeDiscount =
      roomTotal > 0 ? round2((generalDiscount * cumulativeRoom) / roomTotal) : 0
    const groupDiscount = round2(scopedShare + cumulativeDiscount - allocatedDiscount)
    allocatedDiscount = cumulativeDiscount

    const groupTaxable = atLeastZero(round2(groupSubtotal - groupDiscount))
    const tax = round2((groupTaxable * percent) / 100)
    // Rounded ONCE; sgst takes the remainder, so cgst + sgst === tax exactly
    // even for an odd paisa (e.g. tax 0.01 must not become 0.01 + 0.01).
    const cgst = round2(tax / 2)
    const sgst = round2(tax - cgst)

    result.push({
      percent,
      subtotal: groupSubtotal,
      discount: groupDiscount,
      taxable: groupTaxable,
      tax,
      cgst,
      sgst,
    })
  }

  return result
}

/**
 * Split a fixed `total` into `weights.length` paise-exact shares, in
 * proportion to `weights`. The defining guarantee — the one bill-splitting
 * (M18 #2) depends on — is that `sum(shares) === round2(total)` ALWAYS,
 * including odd/prime amounts and zero weights: each share but the last is
 * `round2(total × cumulativeWeight / totalWeight)` minus what was already
 * allocated (the same telescoping trick `groupByTaxRate` uses to allocate
 * discount across tax groups); the LAST share is whatever remains, by
 * construction, rather than independently rounded. Equal weights ⇒ an even
 * N-way split; item-value weights ⇒ a proportional split. Never used to
 * recompute a price — only to divide an already-priced figure.
 */
export function splitProportional(total: number, weights: number[]): number[] {
  const fixedTotal = round2(finite(total))
  const safeWeights = weights.map((w) => atLeastZero(finite(w)))
  const totalWeight = safeWeights.reduce((sum, w) => sum + w, 0)
  if (safeWeights.length === 0) return []
  // No signal to split by (everyone weighted zero) — put it all on the last
  // share deterministically, same "remainder goes to one bucket" rule.
  if (totalWeight <= 0) {
    return safeWeights.map((_, i) => (i === safeWeights.length - 1 ? fixedTotal : 0))
  }

  const shares: number[] = []
  let cumulativeWeight = 0
  let allocated = 0
  for (let i = 0; i < safeWeights.length; i++) {
    cumulativeWeight += safeWeights[i]
    const isLast = i === safeWeights.length - 1
    const cumulativeShare = isLast ? fixedTotal : round2((fixedTotal * cumulativeWeight) / totalWeight)
    const share = round2(cumulativeShare - allocated)
    shares.push(share)
    allocated = cumulativeShare
  }
  return shares
}

/**
 * Split `totalPaise` (a whole number of paise) across `weights` by the
 * largest-remainder method: every share is the floor of its exact
 * proportion, and the paise left over go one each to the shares with the
 * biggest fractional remainders (ties to the earlier index). The shares always
 * sum to `totalPaise` exactly. Unlike splitProportional, which dumps the whole
 * rounding error on the last share, this keeps each share within one paisa of
 * its true proportion — what a manual price override needs, since every share
 * becomes its own taxed line. All-zero weights split evenly. Integer-only,
 * so no float drift.
 */
export function allocateLargestRemainder(totalPaise: number, weights: number[]): number[] {
  if (weights.length === 0) return []
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) {
    throw new RangeError('totalPaise must be a non-negative whole number of paise.')
  }
  const w = weights.map((x) => (Number.isSafeInteger(x) && x > 0 ? x : 0))
  const allZero = w.every((x) => x === 0)
  const ws = allZero ? w.map(() => 1) : w
  const sumW = ws.reduce((a, b) => a + b, 0)

  // floor(total × w / sumW) without ever forming total × w, which could pass
  // 2^53: split total = q·sumW + r, so the product only needs r × w < sumW².
  // That is exact up to a ~₹9 lakh session — far past any real one — and
  // refuses, rather than silently drifting, beyond it.
  const q = Math.floor(totalPaise / sumW)
  const r = totalPaise % sumW
  if (!Number.isSafeInteger(sumW) || !Number.isSafeInteger(sumW * sumW)) {
    throw new RangeError('Session total is too large to allocate exactly.')
  }
  const shares = ws.map((x) => q * x + Math.floor((r * x) / sumW))
  const remainders = ws.map((x, i) => ({ i, rem: (r * x) % sumW }))
  const leftover = totalPaise - shares.reduce((a, b) => a + b, 0)
  remainders.sort((a, b) => b.rem - a.rem || a.i - b.i)
  for (let k = 0; k < leftover; k++) shares[remainders[k].i] += 1
  return shares
}

/**
 * Replace the session (`kind: 'booking'`) lines with a manually set charge
 * (M45 #1). The override is spread over the lines in proportion to their
 * computed totals by largest remainder, so the paise add up exactly; each line
 * keeps its own tax rate, and tax is left to priceBill. An overridden line bills
 * as one computed charge (qty 1) because a qty x rate pair could not reproduce
 * an arbitrary figure. Non-session lines are untouched.
 *
 * Pure and shared: the invoice path and the POS preview both call this, so what
 * the cashier sees is what is billed. Returns null when there is no session
 * line to override.
 */
export function overrideSessionLines(
  lines: BillLine[],
  overrideRupees: number,
): { lines: BillLine[]; computedSessionTotal: number } | null {
  const sessionIdx = lines.flatMap((l, i) => (l.kind === 'booking' ? [i] : []))
  if (sessionIdx.length === 0) return null
  const computed = sessionIdx.map((i) => paise(lines[i].qty * lines[i].unitPrice))
  const shares = allocateLargestRemainder(paise(overrideRupees), computed)

  const out = [...lines]
  sessionIdx.forEach((lineIdx, k) => {
    out[lineIdx] = { ...lines[lineIdx], qty: 1, unitPrice: shares[k] / 100 }
  })
  return { lines: out, computedSessionTotal: computed.reduce((a, b) => a + b, 0) / 100 }
}

/** Tenant-configured service charge inputs (M18 #3) — resolved server-side
 *  from business_profiles + tax_rates, never from the browser. `taxPercent`
 *  is 0 when the tenant hasn't tied the service charge to a tax rate (a
 *  legitimate, deliberately non-default configuration: an untaxed service
 *  charge). */
export type ServiceChargeConfig = { percent: number; taxPercent: number }

export type ServiceChargeResult = {
  percent: number
  amount: number
  taxPercent: number
  tax: number
  cgst: number
  sgst: number
}

/**
 * A restaurant's service charge — a tenant-configured % of the bill,
 * optionally taxed at its own configured GST rate. `subtotal <= 0` or
 * `config.percent <= 0` (the off switch — 0 is the column default) yields an
 * all-zero result, so a caller never needs to special-case "service charge
 * disabled" — it just folds in as zero everywhere.
 *
 * Computed on the PRE-DISCOUNT subtotal (a deliberate choice, documented at
 * the call site in lib/billing/invoice.ts): a discount is a concession on
 * the food, not on the venue's own service charge.
 */
export function computeServiceCharge(subtotal: number, config: ServiceChargeConfig): ServiceChargeResult {
  const percent = atLeastZero(finite(config.percent))
  if (percent <= 0 || atLeastZero(finite(subtotal)) <= 0) {
    return { percent: 0, amount: 0, taxPercent: 0, tax: 0, cgst: 0, sgst: 0 }
  }
  const amount = round2(atLeastZero(finite(subtotal)) * (percent / 100))
  const taxPercent = round2(atLeastZero(finite(config.taxPercent)))
  const tax = taxPercent > 0 ? round2(amount * (taxPercent / 100)) : 0
  // Rounded ONCE; sgst takes the remainder, so cgst + sgst === tax exactly
  // even for an odd paisa.
  const cgst = round2(tax / 2)
  const sgst = round2(tax - cgst)
  return { percent, amount, taxPercent: tax > 0 ? taxPercent : 0, tax, cgst, sgst }
}

/**
 * Fold one more {percent, cgst, sgst} group into a `taxBreakup` array — used
 * to add the service charge's own tax (M18 #3) onto a bill's/check's
 * existing food taxBreakup. Merges into the matching-rate group when one
 * already exists (a real invoice can otherwise end up with two "5%" rows,
 * which is confusing on a GST receipt and wrong for reporting "tax by
 * rate"), otherwise appends a new group and keeps the array sorted by rate,
 * matching priceBill's own ascending-percent ordering. A zero addition is a
 * no-op — the common case, since most bills have no service charge.
 */
export function mergeTaxBreakup(
  breakup: { percent: number; cgst: number; sgst: number }[],
  addition: { percent: number; cgst: number; sgst: number },
): { percent: number; cgst: number; sgst: number }[] {
  if (paise(addition.cgst) === 0 && paise(addition.sgst) === 0) return breakup
  const idx = breakup.findIndex((g) => g.percent === addition.percent)
  if (idx === -1) {
    return [...breakup, addition].sort((a, b) => a.percent - b.percent)
  }
  const merged = [...breakup]
  merged[idx] = {
    percent: addition.percent,
    cgst: round2(merged[idx].cgst + addition.cgst),
    sgst: round2(merged[idx].sgst + addition.sgst),
  }
  return merged
}

// ── the calculation

/**
 * Price a bill.
 */
export function priceBill(input: PricingInput): PricingResult {
  // Step 1 — each line, rounded to paise BEFORE anything is summed. Summing raw
  // qty × unitPrice and rounding once at the end would drift from the line
  // amounts actually printed on the invoice.
  const items: PricedItem[] = (input.lines ?? []).map((line) => {
    const qty = atLeastZero(finite(line.qty))
    const unitPrice = atLeastZero(finite(line.unitPrice))
    const taxPercent = round2(atLeastZero(finite(line.taxPercent)))
    return {
      ...line,
      qty,
      unitPrice,
      taxPercent,
      lineTotal: atLeastZero(round2(qty * unitPrice)),
    }
  })

  // Subtotal is the sum of the ROUNDED line totals — the figure a customer can
  // verify by adding up the printed lines. round2 again because repeated float
  // addition of exact 2-decimal values still drifts (0.1 + 0.2 = 0.30000000000000004).
  const subtotal = round2(items.reduce((sum, i) => sum + i.lineTotal, 0))

  // Step 2 — discount, applied BEFORE tax and capped at the subtotal. A scoped
  // discount (see ScopedDiscount) is capped at its eligible lines first; the
  // general discount is then capped at what is left.
  const scoped = input.scopedDiscount
  const eligibleSubtotal = scoped
    ? round2(items.filter((i) => scoped.appliesTo(i)).reduce((sum, i) => sum + i.lineTotal, 0))
    : 0
  const scopedAmount = scoped ? Math.min(round2(atLeastZero(finite(scoped.amount))), eligibleSubtotal) : 0
  const generalAmount = Math.min(round2(atLeastZero(finite(input.discount ?? 0))), round2(subtotal - scopedAmount))
  const discount = round2(scopedAmount + generalAmount)
  const taxableValue = round2(subtotal - discount)

  // Step 3 — per-rate grouping and discount allocation, factored out into
  // groupByTaxRate (above) so bill-splitting can reproduce these exact same
  // per-group figures later without re-deriving them differently.
  const groups = groupByTaxRate(
    items,
    generalAmount,
    scoped ? { amount: scopedAmount, eligible: (i) => scoped.appliesTo(i) } : undefined,
  )
  const taxBreakup: PricingResult['taxBreakup'] = groups.map((g) => ({
    percent: g.percent,
    cgst: g.cgst,
    sgst: g.sgst,
  }))
  const taxTotal = round2(groups.reduce((sum, g) => sum + g.tax, 0))

  const total = round2(taxableValue + taxTotal)

  return { subtotal, discount, taxableValue, taxBreakup, taxTotal, total, items }
}

// ── session-price override: display rules shared by every screen (M45 #3) ────

/** A price above this multiple of the computed one, or below its reciprocal, asks the staff member to confirm. */
export const SESSION_PRICE_CONFIRM_FACTOR = 2

/**
 * True when `applied` is more than double or less than half of `computed` -
 * the typo guard (3000 for 300). Compared in whole paise, so exactly double or
 * exactly half does NOT ask. Nothing to compare against when computed is 0.
 */
export function sessionPriceNeedsConfirmation(computed: number, applied: number): boolean {
  const c = paise(computed)
  const a = paise(applied)
  if (c <= 0) return false
  return a > c * SESSION_PRICE_CONFIRM_FACTOR || a * SESSION_PRICE_CONFIRM_FACTOR < c
}

/** Plain-language gap between the computed and the new price, e.g. "₹100 over the app price". */
export function describeSessionDifference(computed: number, applied: number, money: (n: number) => string): string {
  const diff = round2(applied - computed)
  if (paise(diff) === 0) return 'Same as the app price'
  return diff > 0 ? `+${money(diff)} over the app price` : `${money(-diff)} under the app price`
}
