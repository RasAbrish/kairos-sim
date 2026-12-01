import type { PriceLevel } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { dayLimits, exposure } from '../src/index.ts';
import { book, fill, flow, T0, terminal, trade } from './helpers/builders.ts';
import { makeEngine } from './helpers/harness.ts';
import { refBook, seedOpenSell, seedPosition, seedState } from './helpers/seeds.ts';

/** Valid crossing on ticker A against a book with the given YES / NO levels. */
const crossingWith = (yes: PriceLevel[] = [[79, 10]], no: PriceLevel[] = [[20, 10]]) => [
  trade({ price: 79, at: T0 + 1_000 }),
  book({ at: T0 + 4_500, yes, no }),
  trade({ price: 80, at: T0 + 5_000 }),
];

describe('T2 · fee-inclusive sizing and selling depth', () => {
  it('T2-01 sizing: q 6 @80, reserve 486 (6×80 + 6 fee); 7 would be 567 > 500', async () => {
    const h = await makeEngine();
    await h.run(crossingWith());
    expect(h.places()).toEqual([expect.objectContaining({ qty: 6, limitPriceCents: 80 })]);
    expect(h.state().ledger.reservations['int-000001']).toMatchObject({ maxDebitCents: 486 });
    expect(7 * (80 + 1)).toBe(567);
  });

  it('T2-02 the pre-submission book is the stop reference: stopRef 474/6, cash 49 514, exposure 486', async () => {
    const h = await makeEngine();
    await h.run([
      ...crossingWith(),
      fill({ orderId: 'ord-000001', qty: 6, price: 80, fee: 6, at: T0 + 5_100 }),
      terminal('ord-000001', 6, T0 + 5_200),
    ]);
    const s = h.state();
    expect(s.positions.A).toMatchObject({
      ownedQty: 6,
      entryQty: 6,
      entryBookId: 'bk-A-4500',
      stopRef: { proceedsCents: 474, qty: 6 },
      exit: { state: 'WATCHING' },
    });
    expect(s.books['bk-A-4500']).toBeDefined();
    expect(s.ledger.cashCents).toBe(49_514);
    expect(exposure(s).totalCents).toBe(486);
    expect(s.ledger.reservations).toEqual({});
    expect(s.intents['int-000001']?.status).toBe('CLOSED');
  });

  it('T2-03 absent YES depth: no buy, INSUFFICIENT_SELL_DEPTH', async () => {
    const h = await makeEngine();
    await h.run(crossingWith([]));
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.audit().find((a) => a.kind === 'SKIP')?.code).toBe('INSUFFICIENT_SELL_DEPTH');
  });

  it('T2-04 YES 79×5 < q 6: INSUFFICIENT_SELL_DEPTH, NOT resized down to 5', async () => {
    const h = await makeEngine();
    await h.run(crossingWith([[79, 5]]));
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.audit().find((a) => a.kind === 'SKIP')).toMatchObject({
      code: 'INSUFFICIENT_SELL_DEPTH',
      detail: { qty: 6, sellDepth: 5 },
    });
  });

  it('T2-05 depth outside the band (79×3 + 76×10, band ≥ 77): INSUFFICIENT_SELL_DEPTH', async () => {
    const h = await makeEngine();
    await h.run(
      crossingWith([
        [79, 3],
        [76, 10],
      ]),
    );
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.audit().find((a) => a.kind === 'SKIP')).toMatchObject({
      code: 'INSUFFICIENT_SELL_DEPTH',
      detail: { sellDepth: 3, bandCents: 77 },
    });
  });

  it('T2-06 ask depth caps q: NO 20×4 ⇒ q 4, reserve 324', async () => {
    const h = await makeEngine();
    await h.run(crossingWith([[79, 10]], [[20, 4]]));
    expect(h.places()).toEqual([expect.objectContaining({ qty: 4 })]);
    expect(h.state().ledger.reservations['int-000001']?.maxDebitCents).toBe(324);
  });

  it('T2-07 a deposit never raises D: +10 000 ⇒ C 60 000, F 10 000, D 50 000, per-buy 500, q 6', async () => {
    const h = await makeEngine();
    await h.run([flow(10_000, T0 + 500), ...crossingWith()]);
    const s = h.state();
    expect(s.ledger.cashCents).toBe(60_000);
    expect(s.ledger.externalNetFlowsCents).toBe(10_000);
    expect(s.day.openingCashD).toBe(50_000);
    expect(dayLimits(s.day, h.config).perBuyLimitCents).toBe(500);
    expect(h.places()).toEqual([expect.objectContaining({ qty: 6 })]);
  });

  it('T2-08 a sale and its fee never raise D or the per-buy limit', async () => {
    const position = seedPosition({ ticker: 'A', owned: 6, costCents: 480, feesCents: 6, entryBookId: 'bk-entry' });
    const sell = seedOpenSell({ ticker: 'A', qty: 6, limitPriceCents: 76 });
    const h = await makeEngine({
      seed: seedState({
        cashCents: 49_514,
        day: { filledBuysToday: 1, grossBuySpendCents: 486 },
        positions: [position],
        intents: [sell],
        books: [refBook('bk-entry', 'A')],
      }),
    });
    await h.run([fill({ orderId: sell.orderId, side: 'SELL', qty: 2, price: 78, fee: 2, at: T0 + 30_100 })]);
    const s = h.state();
    expect(h.codes()).toContain('SELL_FILL');
    expect(s.ledger.cashCents).toBe(49_514 + 2 * 78 - 2);
    expect(s.positions.A).toMatchObject({ ownedQty: 4, exit: { soldQty: 2 } });
    expect(s.day).toMatchObject({ openingCashD: 50_000, filledBuysToday: 1, grossBuySpendCents: 486 });
    expect(dayLimits(s.day, h.config).perBuyLimitCents).toBe(500);
  });
});
