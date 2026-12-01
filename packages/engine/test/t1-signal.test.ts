import { describe, expect, it } from 'vitest';
import { pendingEntrySlots, reservedCents } from '../src/index.ts';
import { book, T0, terminal, trade } from './helpers/builders.ts';
import { makeEngine } from './helpers/harness.ts';

/** Standard happy-path inputs: low 79 @+1000, BK(+4500), crossing 80 @+5000. */
const happyPath = () => [
  trade({ price: 79, at: T0 + 1_000, seq: 1 }),
  book({ at: T0 + 4_500 }),
  trade({ price: 80, at: T0 + 5_000, seq: 2 }),
];

/** T1-11 setup: arm, 81¢ ask book (NO 19×10), crossing → consumed skip. */
const askAboveCap = () => [
  trade({ price: 79, at: T0 + 1_000 }),
  book({ at: T0 + 4_500, no: [[19, 10]] }),
  trade({ price: 80, at: T0 + 5_000 }),
];

describe('T1 · signal lifecycle and consumed skips', () => {
  it('T1-01 79→80 produces exactly one IOC buy (6 @80, reserve 486) when guards pass', async () => {
    const h = await makeEngine();
    await h.run(happyPath());

    expect(h.adapter.writeLog).toEqual([
      expect.objectContaining({
        type: 'PLACE_ORDER',
        side: 'BUY',
        tif: 'IOC',
        limitPriceCents: 80,
        qty: 6,
        ledger: 'PRODUCTION',
        orderId: 'ord-000001',
      }),
    ]);
    const s = h.state();
    expect(Object.values(s.ledger.reservations)).toEqual([
      expect.objectContaining({ maxDebitCents: 486, consumedCents: 0, holdsEntrySlot: true }),
    ]);
    expect(pendingEntrySlots(s)).toBe(1);
    expect(s.signals.A?.phase).toBe('CONSUMED');
    expect(s.intents['int-000001']?.status).toBe('SUBMITTED');
    expect(h.codes()).toEqual(expect.arrayContaining(['ARMED', 'CROSSING', 'ADMITTED', 'DISPATCHED', 'ACKED']));
  });

  it('T1-02 already-high startup (85 then 80) cannot trigger', async () => {
    const h = await makeEngine();
    await h.run([trade({ price: 85, at: T0 + 1_000 }), book({ at: T0 + 1_500 }), trade({ price: 80, at: T0 + 2_000 })]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toEqual(['STARTUP_HIGH', 'NOT_ARMED']);
  });

  it('T1-03 crossing 1 ms after arm expiry (+61001) is ARM_EXPIRED', async () => {
    const h = await makeEngine();
    await h.run([
      trade({ price: 79, at: T0 + 1_000 }),
      book({ at: T0 + 60_500 }),
      trade({ price: 80, at: T0 + 61_001 }),
    ]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toContain('ARM_EXPIRED');
    expect(reservedCents(h.state())).toBe(0);
  });

  it('T1-04 crossing exactly at arm expiry (+61000) is valid', async () => {
    const h = await makeEngine();
    await h.run([
      trade({ price: 79, at: T0 + 1_000 }),
      book({ at: T0 + 60_500 }),
      trade({ price: 80, at: T0 + 61_000 }),
    ]);
    expect(h.places()).toEqual([expect.objectContaining({ side: 'BUY', qty: 6, limitPriceCents: 80 })]);
  });

  it('T1-05 a newer low renews the arm (expiry +110000); crossing at +100500 buys', async () => {
    const h = await makeEngine();
    await h.run([
      trade({ price: 79, at: T0 + 1_000 }),
      trade({ price: 78, at: T0 + 50_000 }),
      book({ at: T0 + 100_000 }),
      trade({ price: 80, at: T0 + 100_500 }),
    ]);
    expect(h.audit().find((a) => a.code === 'ARM_RENEWED')?.detail.armExpiresAtMs).toBe(T0 + 110_000);
    expect(h.places()).toHaveLength(1);
  });

  it('T1-06 resending the crossing event (same id) is DUPLICATE_EVENT: still exactly one BUY', async () => {
    const h = await makeEngine();
    const events = happyPath();
    const crossing = events[2];
    if (crossing === undefined) throw new Error('fixture');
    await h.run([...events, crossing]);
    expect(h.places()).toHaveLength(1);
    expect(h.codes()).toContain('DUPLICATE_EVENT');
    expect(reservedCents(h.state())).toBe(486);
  });

  it('T1-07 a replay with a new id but old seq (2, then 1) is OUT_OF_ORDER: no extra command', async () => {
    const h = await makeEngine();
    await h.run([
      ...happyPath(),
      trade({ price: 80, at: T0 + 5_500, seq: 2, id: 'replay-2' }),
      trade({ price: 80, at: T0 + 5_600, seq: 1, id: 'replay-1' }),
    ]);
    expect(h.places()).toHaveLength(1);
    expect(h.codes().filter((c) => c === 'OUT_OF_ORDER')).toHaveLength(2);
  });

  it('T1-08 a stale crossing (exec +5000, recv +7001) is STALE_EVENT: no command', async () => {
    const h = await makeEngine();
    await h.run([
      trade({ price: 79, at: T0 + 1_000 }),
      book({ at: T0 + 6_000 }),
      trade({ price: 80, at: T0 + 5_000, recvAt: T0 + 7_001 }),
    ]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toContain('STALE_EVENT');
    expect(h.state().signals.A?.phase).toBe('ARMED');
  });

  it('T1-09 a stale low (exec +1000, recv +3001) cannot arm: later fresh 80 is not armed', async () => {
    const h = await makeEngine();
    await h.run([
      trade({ price: 79, at: T0 + 1_000, recvAt: T0 + 3_001 }),
      book({ at: T0 + 3_200 }),
      trade({ price: 80, at: T0 + 3_500 }),
    ]);
    expect(h.adapter.writeLog).toEqual([]);
    // A22: the rejected stale low changes no state, so the 80 is the first ACCEPTED trade and reports the
    // specific not-armed reason STARTUP_HIGH (the AC table lists the generic NOT_ARMED).
    expect(h.codes()).toEqual(['STALE_EVENT', 'STARTUP_HIGH']);
    expect(h.state().signals.A).toMatchObject({ phase: 'IDLE', armedAtMs: null, lastTradePriceCents: 80 });
  });

  it('T1-10 a future-timestamped trade (exec +5000, recv +4000) is rejected with no state change', async () => {
    const h = await makeEngine();
    await h.run([trade({ price: 79, at: T0 + 1_000 })]);
    const before = h.state();
    await h.run([trade({ price: 80, at: T0 + 5_000, recvAt: T0 + 4_000 })]);
    const after = h.state();
    expect(h.codes().at(-1)).toBe('FUTURE_TIMESTAMP');
    expect(after.signals).toEqual(before.signals);
    expect(after.streams).toEqual(before.streams);
    expect(after.ledger).toEqual(before.ledger);
    expect(h.adapter.writeLog).toEqual([]);
  });

  it('T1-11 an 81¢ ask skip is consumed: ASK_ABOVE_CAP, cooldown until +65000', async () => {
    const h = await makeEngine();
    await h.run(askAboveCap());
    expect(h.adapter.writeLog).toEqual([]);
    const skip = h.audit().find((a) => a.code === 'ASK_ABOVE_CAP');
    expect(skip).toMatchObject({ kind: 'SKIP', ticker: 'A', detail: { askCents: 81, capCents: 80 } });
    expect(h.audit().find((a) => a.code === 'COOLDOWN_STARTED')?.detail.cooldownUntilMs).toBe(T0 + 65_000);
    expect(h.state().signals.A).toMatchObject({ phase: 'COOLDOWN', cooldownUntilMs: T0 + 65_000 });
    expect(reservedCents(h.state())).toBe(0);
  });

  it('T1-12 no revival on a cheaper quote inside the cooldown', async () => {
    const h = await makeEngine();
    await h.run([
      ...askAboveCap(),
      book({ at: T0 + 6_000, no: [[20, 10]] }),
      trade({ price: 79, at: T0 + 6_500 }),
      trade({ price: 80, at: T0 + 7_000 }),
    ]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes().at(-1)).toBe('COOLDOWN_ACTIVE');
  });

  it('T1-13 after the cooldown a new low and a new crossing buy exactly once', async () => {
    const h = await makeEngine();
    await h.run([
      ...askAboveCap(),
      trade({ price: 79, at: T0 + 65_000 }),
      book({ at: T0 + 70_000 }),
      trade({ price: 80, at: T0 + 70_500 }),
    ]);
    expect(h.places()).toEqual([expect.objectContaining({ side: 'BUY', qty: 6 })]);
  });

  it('T1-14 a low inside the cooldown does not count after it ends: NEEDS_NEW_LOW', async () => {
    const h = await makeEngine();
    await h.run([
      ...askAboveCap(),
      trade({ price: 79, at: T0 + 64_000 }),
      book({ at: T0 + 65_500 }),
      trade({ price: 80, at: T0 + 66_000 }),
    ]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes().at(-1)).toBe('NEEDS_NEW_LOW');
  });

  it('T1-15 a zero-fill releases 486 and the slot, starts cooldown, and cannot revive', async () => {
    const h = await makeEngine();
    await h.run([...happyPath(), terminal('ord-000001', 0, T0 + 5_200)]);
    let s = h.state();
    expect(h.audit().find((a) => a.code === 'RESERVATION_RELEASED')?.detail.releasedCents).toBe(486);
    expect(h.codes()).toEqual(expect.arrayContaining(['SLOT_RELEASED', 'COOLDOWN_STARTED']));
    expect(reservedCents(s)).toBe(0);
    expect(pendingEntrySlots(s)).toBe(0);
    expect(s.day.filledBuysToday).toBe(0);
    expect(s.intents['int-000001']?.status).toBe('CLOSED');

    await h.run([
      book({ at: T0 + 6_000, no: [[25, 10]] }), // cheaper: 75¢ ask
      trade({ price: 79, at: T0 + 6_200 }),
      trade({ price: 80, at: T0 + 6_500 }),
    ]);
    s = h.state();
    expect(h.places()).toHaveLength(1);
    expect(h.codes().at(-1)).toBe('COOLDOWN_ACTIVE');
    expect(s.signals.A).toMatchObject({ phase: 'COOLDOWN', cooldownUntilMs: T0 + 65_200 });
  });
});
