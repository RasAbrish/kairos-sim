import type { PriceLevel } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { book, fill, T0, terminal } from './helpers/builders.ts';
import { makeEngine } from './helpers/harness.ts';
import { refBook, seedPosition, seedState } from './helpers/seeds.ts';
import { tempJsonStore } from './helpers/temp-store.ts';

/** Position from T2-02: owned 6, entry book YES 79×10 ⇒ stopRef 474/6 (B_entry = 79¢). */
const heldPosition = () =>
  seedState({
    cashCents: 49_514,
    day: { filledBuysToday: 1, grossBuySpendCents: 486 },
    positions: [
      seedPosition({
        ticker: 'A',
        owned: 6,
        costCents: 480,
        feesCents: 6,
        stopRef: { proceedsCents: 474, qty: 6 },
        entryBookId: 'bk-entry',
      }),
    ],
    books: [refBook('bk-entry', 'A')],
  });

const tB = T0 + 30_000; // triggering book time
const tT = tB + 200; // partial exit reconciled (TERMINAL)
const yesBook = (at: number, yes: PriceLevel[], recvAt?: number) =>
  book({ at, yes, no: [[21, 10]], ...(recvAt !== undefined ? { recvAt } : {}) });

/** T3-02 then T3-03: SELL 6 @76, partial fill 2 @78, TERMINAL 2 at tT. */
const triggerThenPartial = () => [
  yesBook(tB, [[78, 10]]),
  fill({ orderId: 'ord-000001', side: 'SELL', qty: 2, price: 78, fee: 2, at: tB + 100 }),
  terminal('ord-000001', 2, tT),
];

describe('T3 · fixed, latched exits', () => {
  it('T3-01 equality B = 474/6 = B_entry does not exit; state WATCHING', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [[79, 10]])]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.state().positions.A?.exit).toMatchObject({ state: 'WATCHING', latchedAtMs: null });
    expect(h.audit().at(-1)).toMatchObject({ code: 'STOP_NOT_TRIGGERED', detail: { proceedsNow: 474, qty: 6 } });
  });

  it('T3-02 B = 468/6 < 474/6 latches and sells 6 IOC @76', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [[78, 10]])]);
    expect(h.places()).toEqual([
      expect.objectContaining({ side: 'SELL', tif: 'IOC', qty: 6, limitPriceCents: 76, ledger: 'PRODUCTION' }),
    ]);
    expect(h.state().positions.A?.exit).toMatchObject({ latchedAtMs: tB, state: 'SELL_PENDING' });
    expect(h.codes()).toEqual(expect.arrayContaining(['STOP_TRIGGERED', 'DISPATCHED', 'ACKED']));
  });

  it('T3-03 partial exit + 85¢ rebound: owned 4, RETRY_WAIT, no sell, latch held', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([...triggerThenPartial(), yesBook(tT + 1_000, [[85, 10]])]);
    const p = h.state().positions.A;
    expect(p).toMatchObject({
      ownedQty: 4,
      exit: { state: 'RETRY_WAIT', latchedAtMs: tB, soldQty: 2, lastSellTerminalAtMs: tT },
    });
    expect(h.places()).toHaveLength(1);
    expect(h.codes().slice(-2)).toEqual(['EXIT_LATCH_HELD', 'EXIT_RETRY_WAIT']);
    expect(h.audit().at(-1)?.detail.retryAfterMs).toBe(tT + 2_000);
  });

  it('T3-04 retry is priced from the fresh bid: SELL 4 @83 (85−2, not 79−2)', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([...triggerThenPartial(), yesBook(tT + 1_000, [[85, 10]]), yesBook(tT + 2_000, [[85, 10]])]);
    expect(h.places().map((c) => [c.side, c.qty, c.limitPriceCents])).toEqual([
      ['SELL', 6, 76],
      ['SELL', 4, 83],
    ]);
  });

  it('T3-05 75¢ best bid latches and sells 6 @73', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [[75, 10]])]);
    expect(h.places()).toEqual([expect.objectContaining({ side: 'SELL', qty: 6, limitPriceCents: 73 })]);
  });

  it('T3-06 no bids (fresh, B = 0): latched, no command, EXIT_NO_BIDS, BLOCKED_NO_BIDS, owned still 6', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [])]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.state().positions.A).toMatchObject({ ownedQty: 6, exit: { state: 'BLOCKED_NO_BIDS', latchedAtMs: tB } });
    expect(h.codes()).toEqual(['STOP_TRIGGERED', 'EXIT_NO_BIDS']);
  });

  it('T3-07 a stale 70¢ book (now − 2001) is not evaluated, not a mark: WATCHING, EXIT_BOOK_STALE', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [[70, 10]], tB + 2_001)]);
    const s = h.state();
    expect(h.adapter.writeLog).toEqual([]);
    expect(s.positions.A?.exit).toMatchObject({ state: 'WATCHING', latchedAtMs: null });
    expect(s.latestBookIdByTicker.A).toBeUndefined();
    expect(h.codes()).toEqual(['STALE_EVENT', 'EXIT_BOOK_STALE']);
  });

  it('T3-08 no oversell while a sell is in flight: a second trigger is EXIT_SELL_PENDING', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [[78, 10]]), yesBook(tB + 500, [[77, 10]])]);
    expect(h.places()).toHaveLength(1);
    expect(h.audit().at(-1)).toMatchObject({ kind: 'BLOCK', code: 'EXIT_SELL_PENDING' });
  });

  it('T3-09 every later sell qty ≤ owned − in-flight (4)', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([
      ...triggerThenPartial(),
      yesBook(tT + 2_000, [[85, 10]]), // retry: SELL 4
      yesBook(tT + 2_500, [[70, 10]]), // still in flight: nothing more
      fill({ orderId: 'ord-000002', side: 'SELL', qty: 1, price: 83, fee: 1, at: tT + 2_600 }),
      terminal('ord-000002', 1, tT + 2_700),
      yesBook(tT + 4_700, [[70, 10]]), // retry for the remaining 3 only
    ]);
    const sells = h.places().map((c) => c.qty);
    expect(sells).toEqual([6, 4, 3]);
    expect(h.codes()).toContain('EXIT_SELL_PENDING');
    expect(h.state().positions.A?.ownedQty).toBe(3);
  });

  it('T3-10 save/load keeps stopRef, entryBookId, latch, RETRY_WAIT and soldQty identical', async () => {
    const h = await makeEngine({ seed: heldPosition(), store: await tempJsonStore() });
    await h.run([...triggerThenPartial(), yesBook(tT + 1_000, [[85, 10]])]); // = T3-03
    await h.engine.save();
    const before = h.state();

    const r = await h.restart(tT + 1_500);
    const after = r.state();
    expect(after.positions.A).toEqual(before.positions.A);
    expect(after.positions.A).toMatchObject({
      ownedQty: 4,
      stopRef: { proceedsCents: 474, qty: 6 },
      entryBookId: 'bk-entry',
      exit: { state: 'RETRY_WAIT', latchedAtMs: tB, soldQty: 2, lastSellTerminalAtMs: tT },
    });
    expect(after.books['bk-entry']).toEqual(before.books['bk-entry']);
    expect(r.adapter.writeLog).toEqual([]);

    // the restored latch still acts: retry due at tT + 2000 sells the remaining 4 @83
    await r.run([yesBook(tT + 2_000, [[85, 10]])]);
    expect(r.places()).toEqual([expect.objectContaining({ side: 'SELL', qty: 4, limitPriceCents: 83 })]);
  });

  it('T3-11 thin book: unfillable quantity adds 0 ⇒ B = 160/6 < 79 triggers (SELL 6 @78)', async () => {
    const h = await makeEngine({ seed: heldPosition() });
    await h.run([yesBook(tB, [[80, 2]])]);
    expect(h.audit().find((a) => a.code === 'STOP_TRIGGERED')?.detail.proceedsNow).toBe(160);
    expect(h.places()).toEqual([expect.objectContaining({ side: 'SELL', qty: 6, limitPriceCents: 78 })]);
  });
});
