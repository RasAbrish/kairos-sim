import { readFile } from 'node:fs/promises';
import type { PriceLevel } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { exposure, pendingEntrySlots, reservedCents } from '../src/index.ts';
import { book, fill, op, T0, terminal, trade, unknown } from './helpers/builders.ts';
import { makeEngine, waitFor } from './helpers/harness.ts';
import { refBook, seedPosition, seedState } from './helpers/seeds.ts';
import { tempJsonStore } from './helpers/temp-store.ts';

const happyPath = () => [
  trade({ price: 79, at: T0 + 1_000 }),
  book({ at: T0 + 4_500 }),
  trade({ price: 80, at: T0 + 5_000 }),
];

/** T5-01: the T1-01 order (ord-000001, q 6, 486 reserved) reported UNKNOWN. */
async function unknownBuy() {
  const h = await makeEngine({ store: await tempJsonStore() });
  await h.run([...happyPath(), unknown('ord-000001', T0 + 5_200)]);
  return h;
}

/** T5-02: T5-01 → save → process restart (fresh adapter, Engine.load from state.json). */
async function restartedAfterUnknown() {
  const h = await unknownBuy();
  await h.engine.save();
  return { before: h.state(), r: await h.restart(T0 + 10_000) };
}

/** Crossing on ticker t after the restart. */
const crossingOn = (ticker: string, gameId: string, at: number) => [
  trade({ ticker, gameId, price: 79, at }),
  book({ ticker, gameId, at: at + 500 }),
  trade({ ticker, gameId, price: 80, at: at + 1_000 }),
];

describe('T5 · unknown outcomes and restart', () => {
  it('T5-01 UNKNOWN keeps every obligation: 486 reserved, slot held, exposure 486, intent UNKNOWN', async () => {
    const h = await unknownBuy();
    const s = h.state();
    expect(s.ledger.reservations['int-000001']).toMatchObject({
      maxDebitCents: 486,
      consumedCents: 0,
      holdsEntrySlot: true,
    });
    expect(pendingEntrySlots(s)).toBe(1);
    expect(exposure(s).totalCents).toBe(486);
    expect(s.intents['int-000001']?.status).toBe('UNKNOWN');
  });

  it('T5-02 restart does not resend: empty writeLog, one read-only RECONCILE_ORDER, resume required', async () => {
    const { before, r } = await restartedAfterUnknown();
    const s = r.state();
    expect(r.adapter.writeLog).toEqual([]);
    expect(r.adapter.reconcileLog).toEqual([
      expect.objectContaining({ type: 'RECONCILE_ORDER', orderId: 'ord-000001' }),
    ]);
    expect(s.recovery.resumeRequired).toBe(true);
    expect(s.ledger.reservations).toEqual(before.ledger.reservations);
    expect(s.day).toEqual(before.day);
    expect(pendingEntrySlots(s)).toBe(1);
    expect(exposure(s).totalCents).toBe(486);
    expect(r.codes()).toEqual(['RESTORED_FROM_DISK', 'MARKED_UNKNOWN_ON_RESTORE', 'RECONCILE_REQUESTED']);
  });

  it('T5-03 after RESUME, a valid crossing on the same contract is UNKNOWN_ORDER_ON_CONTRACT', async () => {
    const { r } = await restartedAfterUnknown();
    await r.run([op('RESUME', T0 + 10_500), ...crossingOn('A', 'G1', T0 + 11_000)]);
    expect(r.state().recovery.resumeRequired).toBe(false);
    expect(r.adapter.writeLog).toEqual([]);
    expect(r.audit().at(-1)).toMatchObject({ kind: 'BLOCK', code: 'UNKNOWN_ORDER_ON_CONTRACT', ticker: 'A' });
  });

  it('T5-04 no silent resume: without RESUME a crossing on another ticker is RECOVERY_RESUME_REQUIRED', async () => {
    const { r } = await restartedAfterUnknown();
    await r.run(crossingOn('B', 'G2', T0 + 11_000));
    expect(r.adapter.writeLog).toEqual([]);
    expect(r.audit().find((a) => a.kind === 'SKIP')).toMatchObject({ code: 'RECOVERY_RESUME_REQUIRED', ticker: 'B' });
  });

  it('T5-05 reconcile partial + terminal: owned 2, count +1, 162 consumed, 324 released exactly once', async () => {
    const { r } = await restartedAfterUnknown();
    await r.run([
      fill({ orderId: 'ord-000001', qty: 2, price: 80, fee: 2, at: T0 + 5_100, recvAt: T0 + 11_000, fillId: 'f1' }),
      terminal('ord-000001', 2, T0 + 11_100),
    ]);
    const s = r.state();
    expect(s.positions.A?.ownedQty).toBe(2);
    expect(s.day.filledBuysToday).toBe(1);
    expect(s.day.grossBuySpendCents).toBe(162);
    expect(s.ledger.cashCents).toBe(50_000 - 162);
    expect(s.ledger.reservations).toEqual({});
    expect(
      r
        .audit()
        .filter((a) => a.code === 'RESERVATION_RELEASED')
        .map((a) => a.detail.releasedCents),
    ).toEqual([324]);
    expect(s.intents['int-000001']?.status).toBe('CLOSED');
  });

  it('T5-06 a replayed fill is FILL_DUPLICATE: owned, count, cash and reservations unchanged', async () => {
    const { r } = await restartedAfterUnknown();
    const f1 = fill({
      orderId: 'ord-000001',
      qty: 2,
      price: 80,
      fee: 2,
      at: T0 + 5_100,
      recvAt: T0 + 11_000,
      fillId: 'f1',
    });
    await r.run([f1, terminal('ord-000001', 2, T0 + 11_100)]);
    const before = r.state();
    await r.run([{ ...f1, receivedAtMs: T0 + 12_000 }]);
    const after = r.state();
    expect(r.audit().at(-1)).toMatchObject({
      kind: 'FILL_DUPLICATE',
      code: 'DUPLICATE_EVENT',
      detail: { fillId: 'f1' },
    });
    expect(after.positions).toEqual(before.positions);
    expect(after.day).toEqual(before.day);
    expect(after.ledger).toEqual(before.ledger);
  });

  it('T5-07 terminal before fill: TERMINAL_AWAITING_FILLS, 324 released, 162 held until the fill, then CLOSED', async () => {
    const h = await makeEngine({ store: await tempJsonStore() });
    await h.run([...happyPath(), terminal('ord-000001', 2, T0 + 5_200)]);
    let s = h.state();
    expect(s.intents['int-000001']?.status).toBe('TERMINAL_AWAITING_FILLS');
    expect(h.audit().at(-1)).toMatchObject({ code: 'RESERVATION_RELEASED', detail: { releasedCents: 324 } });
    expect(reservedCents(s)).toBe(162);

    await h.run([fill({ orderId: 'ord-000001', qty: 2, price: 80, fee: 2, at: T0 + 5_150, recvAt: T0 + 5_400 })]);
    s = h.state();
    expect(s.intents['int-000001']?.status).toBe('CLOSED');
    expect(reservedCents(s)).toBe(0);
    expect(s.positions.A?.ownedQty).toBe(2);
  });

  it('T5-08 an UNKNOWN exit blocks duplicate sells, also after save/load', async () => {
    const seed = seedState({
      positions: [
        seedPosition({
          ticker: 'A',
          owned: 6,
          costCents: 480,
          feesCents: 6,
          stopRef: { proceedsCents: 474, qty: 6 },
          entryBookId: 'bk-e',
        }),
      ],
      books: [refBook('bk-e', 'A')],
    });
    const trigger = (at: number, yes: PriceLevel[]) => book({ at, yes, no: [[21, 10]] });
    const h = await makeEngine({ seed, store: await tempJsonStore() });
    await h.run([
      trigger(T0 + 30_000, [[78, 10]]),
      unknown('ord-000001', T0 + 30_100),
      trigger(T0 + 31_000, [[77, 10]]),
    ]);
    expect(h.places()).toHaveLength(1);
    expect(h.audit().at(-1)).toMatchObject({ code: 'EXIT_SELL_UNKNOWN' });

    await h.engine.save();
    const r = await h.restart(T0 + 32_000);
    expect(r.state().positions.A?.exit).toMatchObject({ state: 'SELL_UNKNOWN', latchedAtMs: T0 + 30_000 });
    await r.run([trigger(T0 + 33_000, [[70, 10]]), trigger(T0 + 36_000, [[65, 10]])]);
    expect(r.adapter.writeLog).toEqual([]);
    expect(r.codes().filter((c) => c === 'EXIT_SELL_UNKNOWN')).toHaveLength(2);
    expect(r.adapter.reconcileLog).toEqual([expect.objectContaining({ orderId: 'ord-000001' })]);
  });

  it('T5-09 crash between persist and ack: PENDING_SUBMIT on disk becomes UNKNOWN on load, never resent', async () => {
    const store = await tempJsonStore();
    const h = await makeEngine({ store, deferSubmit: true });
    await h.run([trade({ price: 79, at: T0 + 1_000 }), book({ at: T0 + 4_500 })]);
    h.clock.set(T0 + 5_000);
    void h.engine.handle(trade({ price: 80, at: T0 + 5_000 })); // submit never acks: the process "dies" here
    await waitFor(() => h.adapter.pendingSubmits === 1);
    const onDisk = JSON.parse(await readFile(store.path, 'utf8'));
    expect(onDisk.intents['int-000001'].status).toBe('PENDING_SUBMIT'); // write-ahead happened before dispatch

    const r = await h.restart(T0 + 20_000);
    const s = r.state();
    expect(s.intents['int-000001']?.status).toBe('UNKNOWN');
    expect(r.adapter.writeLog).toEqual([]);
    expect(r.adapter.reconcileLog).toHaveLength(1);
    expect(reservedCents(s)).toBe(486);
    expect(r.audit()[1]?.detail).toMatchObject({ previousStatus: 'PENDING_SUBMIT' });
  });
});
