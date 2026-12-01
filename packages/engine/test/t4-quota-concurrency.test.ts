import type { EngineState, Position } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { exposure, NoopGate, pendingEntrySlots, remainingCents } from '../src/index.ts';
import { book, fill, T0, terminal, trade } from './helpers/builders.ts';
import { flushMicrotasks, makeEngine } from './helpers/harness.ts';
import { seedOpenBuy, seedPosition, seedState } from './helpers/seeds.ts';

/** Arm ticker t (game g) with a fresh standard book; return its crossing (not yet handled). */
const armed = (ticker: string, gameId: string) => ({
  setup: [trade({ ticker, gameId, price: 79, at: T0 + 1_000 }), book({ ticker, gameId, at: T0 + 4_500 })],
  cross: trade({ ticker, gameId, price: 80, at: T0 + 5_000 }),
});

/** T4-01 setup: filledBuysToday 99, A (G1) and B (G2) armed, both crossings handled concurrently. */
async function concurrentCrossingsAt99(gate?: NoopGate) {
  const h = await makeEngine({
    seed: seedState({ day: { filledBuysToday: 99 } }),
    deferSubmit: true,
    ...(gate ? { gate } : {}),
  });
  const a = armed('A', 'G1');
  const b = armed('B', 'G2');
  await h.run([...a.setup, ...b.setup].sort((x, y) => x.receivedAtMs - y.receivedAtMs));
  h.clock.set(T0 + 5_000);
  const both = Promise.all([h.engine.handle(a.cross), h.engine.handle(b.cross)]);
  await flushMicrotasks(); // both handlers are now inside / queued at the gate
  h.adapter.releaseAll(); // resolve the deferred submit(s)
  await both;
  return h;
}

/** One admitted BUY (q 6, ord-000001) on A at filledBuysToday 99. */
async function admittedAt99() {
  const h = await makeEngine({ seed: seedState({ day: { filledBuysToday: 99 } }) });
  const a = armed('A', 'G1');
  await h.run([...a.setup, a.cross]);
  expect(h.places()).toHaveLength(1);
  return h;
}

/** Crossing on A1 (game G1) after seeding `extra` state. */
async function crossingWithSeed(seed: EngineState) {
  const h = await makeEngine({ seed });
  const a = armed('A1', 'G1');
  await h.run([...a.setup, a.cross]);
  return h;
}

/** Positions in other games summing to `total` exposure: n × 1 000 plus a remainder, one game each. */
function otherGamePositions(total: number): Position[] {
  const out: Position[] = [];
  let left = total;
  for (let g = 3; left > 0; g++) {
    const cents = Math.min(1_000, left);
    out.push(seedPosition({ ticker: `P${g}`, gameId: `G${g}`, owned: 10, costCents: cents - 10, feesCents: 10 }));
    left -= cents;
  }
  return out;
}

describe('T4 · quota, exposure and concurrent requests', () => {
  it('T4-01 two concurrent crossings at 99 filled buys: exactly one PLACE_ORDER, the other DAILY_BUY_QUOTA', async () => {
    const h = await concurrentCrossingsAt99();
    h.check();
    expect(h.places()).toHaveLength(1);
    expect(h.audit().filter((a) => a.code === 'DAILY_BUY_QUOTA')).toHaveLength(1);
    const s = h.state();
    expect(pendingEntrySlots(s)).toBe(1);
    expect(Object.keys(s.ledger.reservations)).toHaveLength(1);
  });

  // Mutation check: with the gate replaced by a no-op, both handlers check the quota before either
  // reservation is committed (the write-ahead save is awaited in between), so TWO orders go out.
  // This test is EXPECTED to fail; that proves T4-01 detects the race the gate prevents.
  it.fails('T4-02 with a no-op gate the race is real (expected failure: 2 orders reach the adapter)', async () => {
    const h = await concurrentCrossingsAt99(new NoopGate());
    expect(h.places()).toHaveLength(1);
    h.check();
  });

  it('T4-03 the first partial fill converts the slot: count 100, pending 0, remaining 486 − 162 = 324', async () => {
    const h = await admittedAt99();
    await h.run([fill({ orderId: 'ord-000001', qty: 2, price: 80, fee: 2, at: T0 + 5_100 })]);
    const s = h.state();
    expect(s.day.filledBuysToday).toBe(100);
    expect(pendingEntrySlots(s)).toBe(0);
    const r = s.ledger.reservations['int-000001'];
    expect(r && remainingCents(r)).toBe(324);
  });

  it('T4-04 later fills do not count again; TERMINAL 3 releases the remaining 243 exactly once', async () => {
    const h = await admittedAt99();
    await h.run([
      fill({ orderId: 'ord-000001', qty: 2, price: 80, fee: 2, at: T0 + 5_100 }),
      fill({ orderId: 'ord-000001', qty: 1, price: 80, fee: 1, at: T0 + 5_150 }),
      terminal('ord-000001', 3, T0 + 5_200),
    ]);
    const s = h.state();
    expect(s.day.filledBuysToday).toBe(100);
    const releases = h.audit().filter((a) => a.code === 'RESERVATION_RELEASED');
    expect(releases.map((a) => a.detail.releasedCents)).toEqual([243]);
    expect(s.ledger.reservations).toEqual({});
    expect(s.positions.A?.ownedQty).toBe(3);
  });

  it('T4-05 a zero-fill releases the slot and 486, count stays 99, cooldown starts', async () => {
    const h = await admittedAt99();
    await h.run([terminal('ord-000001', 0, T0 + 5_200)]);
    const s = h.state();
    expect(pendingEntrySlots(s)).toBe(0);
    expect(s.day.filledBuysToday).toBe(99);
    expect(h.audit().find((a) => a.code === 'RESERVATION_RELEASED')?.detail.releasedCents).toBe(486);
    expect(h.codes()).toContain('COOLDOWN_STARTED');
    expect(s.signals.A?.phase).toBe('COOLDOWN');
  });

  // Needs the exit engine (P3). Flip to it() in P3; it.fails turns red automatically once SELL is emitted.
  it.fails('T4-06 exits keep working at 100 filled buys [pending P3: exit engine]', async () => {
    const h = await makeEngine({
      seed: seedState({
        day: { filledBuysToday: 100 },
        positions: [seedPosition({ ticker: 'A', owned: 6, costCents: 480, feesCents: 6 })],
      }),
    });
    await h.run([book({ at: T0 + 30_000, yes: [[78, 10]], no: [[21, 10]] })]);
    expect(h.places()).toEqual([expect.objectContaining({ side: 'SELL', qty: 6, limitPriceCents: 76 })]);
  });

  it('T4-07 total cap equality: seeded 9 919 ⇒ q 1, reserve 81, total exposure = 10 000', async () => {
    const h = await crossingWithSeed(seedState({ positions: otherGamePositions(9_919) }));
    expect(h.places()).toEqual([expect.objectContaining({ ticker: 'A1', qty: 1 })]);
    expect(h.state().ledger.reservations['int-000001']?.maxDebitCents).toBe(81);
    expect(exposure(h.state()).totalCents).toBe(10_000);
  });

  it('T4-08 total cap +1¢: seeded 9 920 ⇒ no buy, SIZE_ZERO_TOTAL_EXPOSURE', async () => {
    const h = await crossingWithSeed(seedState({ positions: otherGamePositions(9_920) }));
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toContain('SIZE_ZERO_TOTAL_EXPOSURE');
  });

  const sameGameSeed = (positionExposure: number) => {
    const pending = seedOpenBuy({ ticker: 'A2', gameId: 'G1', plannedQty: 6 }); // 486 pending
    return seedState({
      intents: [pending.intent],
      reservations: [pending.reservation],
      books: [pending.book],
      positions: [
        seedPosition({ ticker: 'A3', gameId: 'G1', owned: 6, costCents: positionExposure - 6, feesCents: 6 }),
      ],
    });
  };

  it('T4-09 per-game equality incl. pending: 486 pending + 433 held = 919 ⇒ q 1, game G1 = 1 000', async () => {
    const h = await crossingWithSeed(sameGameSeed(433));
    expect(h.places()).toEqual([expect.objectContaining({ ticker: 'A1', qty: 1 })]);
    expect(exposure(h.state()).byGame.get('G1')).toBe(1_000);
  });

  it('T4-10 per-game +1¢: 486 + 434 = 920 ⇒ no buy, SIZE_ZERO_GAME_EXPOSURE', async () => {
    const h = await crossingWithSeed(sameGameSeed(434));
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toContain('SIZE_ZERO_GAME_EXPOSURE');
  });

  it('T4-11 slot cap: 20 active contracts ⇒ a 21st crossing is SLOT_CAP', async () => {
    const positions = Array.from({ length: 20 }, (_, i) =>
      seedPosition({ ticker: `P${i}`, gameId: `G${100 + i}`, owned: 1, costCents: 10, feesCents: 1 }),
    );
    const h = await crossingWithSeed(seedState({ positions }));
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toContain('SLOT_CAP');
  });

  it('T4-12 one intent per contract: a crossing on A with an open intent on A is ACTIVE_INTENT_OR_POSITION', async () => {
    const open = seedOpenBuy({ ticker: 'A', gameId: 'G1', plannedQty: 6 });
    const h = await makeEngine({
      seed: seedState({ intents: [open.intent], reservations: [open.reservation], books: [open.book] }),
    });
    const a = armed('A', 'G1');
    await h.run([...a.setup, a.cross]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toContain('ACTIVE_INTENT_OR_POSITION');
    expect(Object.keys(h.state().ledger.reservations)).toEqual([open.intent.intentId]);
  });
});
