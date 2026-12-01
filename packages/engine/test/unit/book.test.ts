import type { PriceLevel } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import {
  asksFromNoBids,
  bestAsk,
  bestYesBid,
  eligibleAskDepth,
  isBelowStop,
  isFresh,
  proceeds,
  sellDepthInBand,
  sellLimitPrice,
} from '../../src/core/book.ts';
import { deepFreeze } from '../helpers/builders.ts';

const levels = (...l: PriceLevel[]): PriceLevel[] => deepFreeze(l);

describe('book: asks from NO bids (R-ENT-02)', () => {
  it('R-ENT-02 YES ask = 100 − NO bid (standard book: NO 20×10 ⇒ ask 80×10)', () => {
    expect(asksFromNoBids(levels([20, 10]))).toEqual([[80, 10]]);
    expect(bestAsk(levels([20, 10]))).toBe(80);
  });

  it('R-ENT-02 sorts best (lowest) ask first, drops empty levels, does not mutate input', () => {
    expect(asksFromNoBids(levels([19, 5], [21, 3], [22, 0]))).toEqual([
      [79, 3],
      [81, 5],
    ]);
  });

  it('R-ENT-02 81¢ ask from NO 19 (T1-11 vector); empty book has no ask / no bid', () => {
    expect(bestAsk(levels([19, 10]))).toBe(81);
    expect(bestAsk(levels())).toBeNull();
    expect(bestYesBid(levels())).toBeNull();
  });

  it('R-ENT-03 eligible ask depth only counts asks ≤ cap (NO price ≥ 20)', () => {
    expect(eligibleAskDepth(levels([20, 4]), 80)).toBe(4);
    expect(eligibleAskDepth(levels([20, 2], [19, 10], [25, 3]), 80)).toBe(5);
    expect(eligibleAskDepth(levels([19, 10]), 80)).toBe(0);
  });
});

describe('book: proceeds B(q) (R-EXT-01)', () => {
  it('R-EXT-01 entry reference: 6 into YES 79×10 = 474 (T2-02 vector, B_entry = 79¢)', () => {
    expect(proceeds(levels([79, 10]), 6)).toBe(474);
  });

  it('R-EXT-01 78¢ book: 6 ⇒ 468 (T3-02 vector)', () => {
    expect(proceeds(levels([78, 10]), 6)).toBe(468);
  });

  it('R-EXT-01 walks best → worst across levels, regardless of input order', () => {
    expect(proceeds(levels([76, 10], [79, 3]), 6)).toBe(3 * 79 + 3 * 76);
  });

  it('R-EXT-01 unfillable quantity adds 0: 6 into YES 80×2 = 160 (T3-11 vector); no bids = 0', () => {
    expect(proceeds(levels([80, 2]), 6)).toBe(160);
    expect(proceeds(levels(), 6)).toBe(0);
  });
});

describe('book: sell price and sell-depth band (R-EXT-05, R-ENT-04)', () => {
  it.each([
    [78, 76, 'T3-02'],
    [85, 83, 'T3-04 retry from fresh bid, not 79−2'],
    [75, 73, 'T3-05'],
    [2, 1, 'floor at 1¢'],
    [1, 1, 'floor at 1¢'],
  ])('R-EXT-05 sell limit for best bid %i = %i (%s)', (bid, limit) => {
    expect(sellLimitPrice(bid, 2)).toBe(limit);
  });

  it('R-ENT-04 band = bestYesBid − 2, depth counts levels at/above the band', () => {
    expect(sellDepthInBand(levels([79, 10]), 2)).toEqual({ bandCents: 77, depth: 10 });
    expect(sellDepthInBand(levels([79, 3], [77, 4], [76, 10]), 2)).toEqual({ bandCents: 77, depth: 7 });
  });

  it('R-ENT-04 depth outside the band does not count (T2-05 vector: 79×3 + 76×10 ⇒ 3)', () => {
    expect(sellDepthInBand(levels([79, 3], [76, 10]), 2)).toEqual({ bandCents: 77, depth: 3 });
  });

  it('R-ENT-04 no YES bids ⇒ no band, depth 0 (T2-03 vector); band floored at 1¢', () => {
    expect(sellDepthInBand(levels(), 2)).toEqual({ bandCents: null, depth: 0 });
    expect(sellDepthInBand(levels([2, 5]), 2)).toEqual({ bandCents: 1, depth: 5 });
  });
});

describe('book: strict stop comparison by cross-multiplication (R-EXT-02)', () => {
  const stopRef = { proceedsCents: 474, qty: 6 };

  it('R-EXT-02 equality never triggers: 474/6 vs 474/6 (T3-01 vector)', () => {
    expect(isBelowStop(474, 6, stopRef)).toBe(false);
  });

  it('R-EXT-02 strictly below triggers: 468/6 and thin 160/6 (T3-02, T3-11 vectors)', () => {
    expect(isBelowStop(468, 6, stopRef)).toBe(true);
    expect(isBelowStop(160, 6, stopRef)).toBe(true);
  });

  it('R-EXT-02 compares rationals exactly when owned qty differs from entry qty', () => {
    // 315/4 = 78.75 < 79 → trigger;  316/4 = 79 = 474/6 → equality, no trigger
    expect(isBelowStop(315, 4, stopRef)).toBe(true);
    expect(isBelowStop(316, 4, stopRef)).toBe(false);
    // rebound: 4 into 85×10 = 340 ⇒ 85¢ ≥ 79¢
    expect(isBelowStop(340, 4, stopRef)).toBe(false);
  });

  it('R-EXT-02 nothing owned or degenerate reference never triggers', () => {
    expect(isBelowStop(0, 0, stopRef)).toBe(false);
    expect(isBelowStop(0, 6, { proceedsCents: 0, qty: 0 })).toBe(false);
  });
});

describe('book: freshness (R-EVT-04)', () => {
  it('R-EVT-04 fresh iff 0 ≤ age ≤ 2000; one ms older is stale; future is never fresh', () => {
    expect(isFresh(1_000, 3_000, 2_000)).toBe(true);
    expect(isFresh(1_000, 3_001, 2_000)).toBe(false);
    expect(isFresh(3_001, 3_000, 2_000)).toBe(false);
  });
});
