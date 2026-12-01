import type { Cents, PriceLevel, Qty, ReasonCode, RiskConfig } from '@kairos/contracts';
import { asksFromNoBids, eligibleAskDepth, sellDepthInBand } from './book.ts';

/** Remaining capital headroom per constraint, in cents. Computed by the ledger at admission time. */
export interface SizingBudgets {
  perBuyCents: Cents;
  freeCashCents: Cents;
  dailySpendRemainingCents: Cents;
  totalExposureHeadroomCents: Cents;
  gameExposureHeadroomCents: Cents;
}

export type SizingSkipCode = Extract<
  ReasonCode,
  | 'ASK_ABOVE_CAP'
  | 'NO_ASK_DEPTH'
  | 'SIZE_ZERO_PER_BUY'
  | 'SIZE_ZERO_FREE_CASH'
  | 'SIZE_ZERO_DAILY_SPEND'
  | 'SIZE_ZERO_TOTAL_EXPOSURE'
  | 'SIZE_ZERO_GAME_EXPOSURE'
  | 'INSUFFICIENT_SELL_DEPTH'
>;

export type SizingResult =
  | {
      ok: true;
      qty: Qty;
      maxDebitCents: Cents;
      perContractDebitCents: Cents;
      bestAskCents: Cents;
      askDepth: Qty;
      sellBandCents: Cents;
      sellDepth: Qty;
    }
  | { ok: false; code: SizingSkipCode; detail: Record<string, number | null> };

/**
 * Binding-constraint order (06 §6.3): when the capital quantity is 0, report the FIRST budget in this
 * order whose floor(budget / 81) is 0. Deterministic and testable.
 */
const BUDGET_ORDER: ReadonlyArray<readonly [keyof SizingBudgets, SizingSkipCode]> = [
  ['perBuyCents', 'SIZE_ZERO_PER_BUY'],
  ['freeCashCents', 'SIZE_ZERO_FREE_CASH'],
  ['dailySpendRemainingCents', 'SIZE_ZERO_DAILY_SPEND'],
  ['totalExposureHeadroomCents', 'SIZE_ZERO_TOTAL_EXPOSURE'],
  ['gameExposureHeadroomCents', 'SIZE_ZERO_GAME_EXPOSURE'],
];

/**
 * Entry sizing for one IOC BUY. Pure; the caller supplies a FRESH book and the budgets.
 *   1. ask ≤ cap must exist            (R-ENT-02)
 *   2. q = min_i floor(budget_i / 81), capped by eligible ask depth   (R-ENT-03)
 *   3. YES depth in the sell band ≥ q, else skip — never resize down   (R-ENT-04)
 */
export function sizeEntry(
  book: { yesBids: ReadonlyArray<PriceLevel>; noBids: ReadonlyArray<PriceLevel> },
  budgets: SizingBudgets,
  config: RiskConfig,
): SizingResult {
  const capCents = config.buyLimitCapCents;
  const perContractDebitCents = capCents + config.feeCentsPerContract;

  // R-ENT-02: YES ask = 100 − NO bid; best ask must be ≤ cap.
  const bestAskCents = asksFromNoBids(book.noBids)[0]?.[0] ?? null;
  if (bestAskCents === null) return { ok: false, code: 'NO_ASK_DEPTH', detail: { capCents } };
  if (bestAskCents > capCents)
    return { ok: false, code: 'ASK_ABOVE_CAP', detail: { askCents: bestAskCents, capCents } };
  const askDepth = eligibleAskDepth(book.noBids, capCents);

  // R-ENT-03: largest whole q with q × (cap + fee) ≤ every budget. Negative headroom counts as 0.
  let capitalQty = Number.POSITIVE_INFINITY;
  for (const [key, code] of BUDGET_ORDER) {
    const q = Math.max(0, Math.floor(budgets[key] / perContractDebitCents));
    if (q === 0) {
      return { ok: false, code, detail: { budgetCents: budgets[key], perContractDebitCents } };
    }
    capitalQty = Math.min(capitalQty, q);
  }
  const qty = Math.min(capitalQty, askDepth);

  // R-ENT-04: enough YES depth at ≥ max(1, bestYesBid − 2) to exit q; never shrink q to pass.
  const { bandCents, depth: sellDepth } = sellDepthInBand(book.yesBids, config.sellDepthOffsetCents);
  if (bandCents === null || sellDepth < qty) {
    return { ok: false, code: 'INSUFFICIENT_SELL_DEPTH', detail: { qty, sellDepth, bandCents } };
  }

  return {
    ok: true,
    qty,
    maxDebitCents: qty * perContractDebitCents,
    perContractDebitCents,
    bestAskCents,
    askDepth,
    sellBandCents: bandCents,
    sellDepth,
  };
}
