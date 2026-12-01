import type { Cents, Ms, PriceLevel, Qty, StopRef } from '@kairos/contracts';

/**
 * Order-book math. Pure, integer-only. Input levels are not assumed sorted or non-empty:
 * every function normalises (drops qty ≤ 0, sorts best-first) before walking.
 */

/** A YES contract plus a NO contract pay out 100¢, so YES ask = 100 − NO bid. */
export const PAYOUT_CENTS: Cents = 100;

/** YES bids, best (highest price) first, empty levels dropped. */
export function yesBidsBestFirst(yesBids: ReadonlyArray<PriceLevel>): PriceLevel[] {
  return yesBids.filter(([, qty]) => qty > 0).sort(([a], [b]) => b - a);
}

/** R-ENT-02: YES asks derived from NO bids (ask = 100 − noBid), best (lowest ask) first. */
export function asksFromNoBids(noBids: ReadonlyArray<PriceLevel>): PriceLevel[] {
  return noBids
    .filter(([, qty]) => qty > 0)
    .map(([price, qty]): PriceLevel => [PAYOUT_CENTS - price, qty])
    .sort(([a], [b]) => a - b);
}

export function bestYesBid(yesBids: ReadonlyArray<PriceLevel>): Cents | null {
  return yesBidsBestFirst(yesBids)[0]?.[0] ?? null;
}

export function bestAsk(noBids: ReadonlyArray<PriceLevel>): Cents | null {
  return asksFromNoBids(noBids)[0]?.[0] ?? null;
}

/** R-ENT-03: ask depth an IOC buy capped at `capCents` can reach (NO levels with price ≥ 100 − cap). */
export function eligibleAskDepth(noBids: ReadonlyArray<PriceLevel>, capCents: Cents): Qty {
  return asksFromNoBids(noBids)
    .filter(([ask]) => ask <= capCents)
    .reduce((sum, [, qty]) => sum + qty, 0);
}

/**
 * R-EXT-01: gross proceeds of selling `qty` into YES bids, walking best → worst.
 * Quantity the book cannot absorb adds 0 (only meaningful on a FRESH book; callers check freshness).
 */
export function proceeds(yesBids: ReadonlyArray<PriceLevel>, qty: Qty): Cents {
  let remaining = qty;
  let total = 0;
  for (const [price, levelQty] of yesBidsBestFirst(yesBids)) {
    if (remaining <= 0) break;
    const take = Math.min(levelQty, remaining);
    total += take * price;
    remaining -= take;
  }
  return total;
}

/** IOC sell limit: max(1, bestYesBid − offset). R-EXT-05 (always from the FRESH bid, never entry − offset). */
export function sellLimitPrice(bestBidCents: Cents, offsetCents: Cents): Cents {
  return Math.max(1, bestBidCents - offsetCents);
}

/**
 * R-ENT-04: YES depth inside the sell band, band = max(1, bestYesBid − offset).
 * No YES bids ⇒ band null, depth 0.
 */
export function sellDepthInBand(
  yesBids: ReadonlyArray<PriceLevel>,
  offsetCents: Cents,
): { bandCents: Cents | null; depth: Qty } {
  const best = bestYesBid(yesBids);
  if (best === null) return { bandCents: null, depth: 0 };
  const bandCents = sellLimitPrice(best, offsetCents);
  const depth = yesBids.filter(([price, qty]) => qty > 0 && price >= bandCents).reduce((sum, [, qty]) => sum + qty, 0);
  return { bandCents, depth };
}

/**
 * R-EXT-02: stop triggers iff B(qNow) < B_entry, strictly. Compared as rationals by cross-multiplication:
 *   proceedsNow / qtyNow < stopRef.proceeds / stopRef.qty  ⇔  proceedsNow × stopRef.qty < stopRef.proceeds × qtyNow
 * Equality never triggers. Nothing owned (or a degenerate stopRef) never triggers.
 */
export function isBelowStop(proceedsNowCents: Cents, qtyNow: Qty, stopRef: StopRef): boolean {
  if (qtyNow <= 0 || stopRef.qty <= 0) return false;
  return proceedsNowCents * stopRef.qty < stopRef.proceedsCents * qtyNow;
}

/** R-EVT-04: a market-data timestamp is fresh iff 0 ≤ now − executedAt ≤ maxAge (future is never fresh). */
export function isFresh(executedAtMs: Ms, now: Ms, maxAgeMs: Ms): boolean {
  const age = now - executedAtMs;
  return age >= 0 && age <= maxAgeMs;
}
