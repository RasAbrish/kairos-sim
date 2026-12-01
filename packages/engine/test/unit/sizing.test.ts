import { DEFAULT_CONFIG, type PriceLevel } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { dayLimits } from '../../src/core/limits.ts';
import { type SizingBudgets, sizeEntry } from '../../src/core/sizing.ts';
import { deepFreeze } from '../helpers/builders.ts';

/** Budgets for D = E0 = C = 50 000, nothing spent or exposed (06 §6.3 worked example). */
const budgets = (o: Partial<SizingBudgets> = {}): SizingBudgets => ({
  perBuyCents: 500,
  freeCashCents: 50_000,
  dailySpendRemainingCents: 50_000,
  totalExposureHeadroomCents: 10_000,
  gameExposureHeadroomCents: 1_000,
  ...o,
});

const bk = (yes: PriceLevel[] = [[79, 10]], no: PriceLevel[] = [[20, 10]]) => deepFreeze({ yesBids: yes, noBids: no });

describe('limits from the frozen day baseline (06 §6.2, R-ENT-09)', () => {
  it('R-ENT-09 D = E0 = 50 000 ⇒ per-buy 500, halt 2 500, total cap 10 000, game cap 1 000, daily cap 50 000', () => {
    expect(dayLimits({ openingCashD: 50_000, openingEquityE0: 50_000 }, DEFAULT_CONFIG)).toEqual({
      perBuyLimitCents: 500,
      lossHaltThresholdCents: 2_500,
      totalExposureCapCents: 10_000,
      perGameCapCents: 1_000,
      dailyGrossBuyCapCents: 50_000,
      maxDebitPerContractCents: 81,
    });
  });

  it('A4 explicit daily gross cap overrides the derived default', () => {
    const limits = dayLimits(
      { openingCashD: 50_000, openingEquityE0: 50_000 },
      { ...DEFAULT_CONFIG, dailyGrossBuyCapCents: 1_234 },
    );
    expect(limits.dailyGrossBuyCapCents).toBe(1_234);
  });
});

describe('entry sizing (R-ENT-02/03/04)', () => {
  it('R-ENT-03 standard size: q = ⌊500/81⌋ = 6, reserve 486; 7 would be 567 > 500 (T2-01 vector)', () => {
    const r = sizeEntry(bk(), budgets(), DEFAULT_CONFIG);
    expect(r).toEqual({
      ok: true,
      qty: 6,
      maxDebitCents: 486,
      perContractDebitCents: 81,
      bestAskCents: 80,
      askDepth: 10,
      sellBandCents: 77,
      sellDepth: 10,
    });
    expect(7 * 81).toBeGreaterThan(500);
  });

  it('R-ENT-03 ask depth caps q: NO 20×4 ⇒ q 4, reserve 324 (T2-06 vector)', () => {
    const r = sizeEntry(bk([[79, 10]], [[20, 4]]), budgets(), DEFAULT_CONFIG);
    expect(r).toMatchObject({ ok: true, qty: 4, maxDebitCents: 324 });
  });

  it('R-ENT-03 only asks ≤ 80 count toward depth: NO 20×2 + 19×10 ⇒ q 2', () => {
    const r = sizeEntry(
      bk(
        [[79, 10]],
        [
          [20, 2],
          [19, 10],
        ],
      ),
      budgets(),
      DEFAULT_CONFIG,
    );
    expect(r).toMatchObject({ ok: true, qty: 2, maxDebitCents: 162 });
  });

  it('R-ENT-02 best ask 81¢ ⇒ ASK_ABOVE_CAP (T1-11 vector), checked before capital', () => {
    const r = sizeEntry(bk([[80, 10]], [[19, 10]]), budgets({ perBuyCents: 0 }), DEFAULT_CONFIG);
    expect(r).toEqual({ ok: false, code: 'ASK_ABOVE_CAP', detail: { askCents: 81, capCents: 80 } });
  });

  it('R-ENT-02 no NO bids at all ⇒ NO_ASK_DEPTH', () => {
    expect(sizeEntry(bk([[79, 10]], []), budgets(), DEFAULT_CONFIG)).toMatchObject({ ok: false, code: 'NO_ASK_DEPTH' });
  });

  it('R-ENT-04 absent YES depth ⇒ INSUFFICIENT_SELL_DEPTH (T2-03 vector)', () => {
    expect(sizeEntry(bk([]), budgets(), DEFAULT_CONFIG)).toMatchObject({ ok: false, code: 'INSUFFICIENT_SELL_DEPTH' });
  });

  it('R-ENT-04 YES 79×5 < q 6 ⇒ skip, NOT resized down to 5 (T2-04 vector)', () => {
    const r = sizeEntry(bk([[79, 5]]), budgets(), DEFAULT_CONFIG);
    expect(r).toEqual({
      ok: false,
      code: 'INSUFFICIENT_SELL_DEPTH',
      detail: { qty: 6, sellDepth: 5, bandCents: 77 },
    });
  });

  it('R-ENT-04 depth outside band (79×3 + 76×10, band ≥ 77) ⇒ INSUFFICIENT_SELL_DEPTH (T2-05 vector)', () => {
    const r = sizeEntry(
      bk([
        [79, 3],
        [76, 10],
      ]),
      budgets(),
      DEFAULT_CONFIG,
    );
    expect(r).toMatchObject({ ok: false, code: 'INSUFFICIENT_SELL_DEPTH', detail: { sellDepth: 3 } });
  });

  it('R-ENT-03 total exposure headroom 81 ⇒ q 1, reserve 81 (T4-07 vector: 9 919 + 81 = 10 000)', () => {
    const r = sizeEntry(bk(), budgets({ totalExposureHeadroomCents: 10_000 - 9_919 }), DEFAULT_CONFIG);
    expect(r).toMatchObject({ ok: true, qty: 1, maxDebitCents: 81 });
  });

  it('R-ENT-03 total exposure headroom 80 ⇒ SIZE_ZERO_TOTAL_EXPOSURE (T4-08 vector)', () => {
    const r = sizeEntry(bk(), budgets({ totalExposureHeadroomCents: 10_000 - 9_920 }), DEFAULT_CONFIG);
    expect(r).toMatchObject({ ok: false, code: 'SIZE_ZERO_TOTAL_EXPOSURE' });
  });

  it('R-ENT-07 per-game headroom 81 ⇒ q 1; 80 ⇒ SIZE_ZERO_GAME_EXPOSURE (T4-09/T4-10 vectors)', () => {
    expect(sizeEntry(bk(), budgets({ gameExposureHeadroomCents: 1_000 - 919 }), DEFAULT_CONFIG)).toMatchObject({
      ok: true,
      qty: 1,
    });
    expect(sizeEntry(bk(), budgets({ gameExposureHeadroomCents: 1_000 - 920 }), DEFAULT_CONFIG)).toMatchObject({
      ok: false,
      code: 'SIZE_ZERO_GAME_EXPOSURE',
    });
  });

  it.each([
    [{ perBuyCents: 80, freeCashCents: 0 }, 'SIZE_ZERO_PER_BUY'],
    [{ freeCashCents: 80, dailySpendRemainingCents: 0 }, 'SIZE_ZERO_FREE_CASH'],
    [{ dailySpendRemainingCents: 80 }, 'SIZE_ZERO_DAILY_SPEND'],
    [{ totalExposureHeadroomCents: -500 }, 'SIZE_ZERO_TOTAL_EXPOSURE'],
  ] as const)('R-ENT-03 binding constraint reported in fixed order: %o ⇒ %s', (override, code) => {
    expect(sizeEntry(bk(), budgets(override), DEFAULT_CONFIG)).toMatchObject({ ok: false, code });
  });

  it('R-ENT-03 the smallest budget binds: free cash 200 ⇒ q 2', () => {
    expect(sizeEntry(bk(), budgets({ freeCashCents: 200 }), DEFAULT_CONFIG)).toMatchObject({ ok: true, qty: 2 });
  });
});
