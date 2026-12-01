import type { EngineState, Mode } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { dailyLossCents } from '../src/index.ts';
import { book, flow, op, T0, terminal, trade, valuation } from './helpers/builders.ts';
import { makeEngine } from './helpers/harness.ts';
import { seedOpenBuy, seedPosition, seedState } from './helpers/seeds.ts';
import { tempJsonStore } from './helpers/temp-store.ts';

/** Open (SUBMITTED) buy on A + held position on P (stop 474/6), in `mode`. */
function openBuyAndHeld(mode: Mode): EngineState {
  const buy = seedOpenBuy({ ticker: 'A', gameId: 'G1', plannedQty: 6 });
  return seedState({
    mode,
    intents: [buy.intent],
    reservations: [buy.reservation],
    books: [buy.book],
    positions: [seedPosition({ ticker: 'P', gameId: 'G5', owned: 6, costCents: 480, feesCents: 6 })],
  });
}

/** A valid crossing on C (fresh book) and a triggering fresh book on P (78¢ < 79¢). */
const stimuli = (at: number) => [
  trade({ ticker: 'C', gameId: 'G3', price: 79, at }),
  book({ ticker: 'C', gameId: 'G3', at: at + 500 }),
  trade({ ticker: 'C', gameId: 'G3', price: 80, at: at + 1_000 }),
  book({ ticker: 'P', gameId: 'G5', at: at + 1_500, yes: [[78, 10]], no: [[21, 10]] }),
];

const lossSeed = (o: { mode?: Mode } = {}) => seedState({ mode: o.mode ?? 'LIVE', cashCents: 40_000 });

describe('T6 · modes and loss halt', () => {
  it.each([
    ['LIVE', 'EXIT_ONLY'],
    ['EXIT_ONLY', 'EXIT_ONLY'],
    ['OFF', 'OFF'],
    ['DEMO', 'DEMO'],
    ['STOPPING', 'STOPPING'],
  ] as const)('T6-01 PAUSE matrix: %s → %s', async (from, to) => {
    const h = await makeEngine({ seed: seedState({ mode: from }) });
    await h.run([op('PAUSE', T0 + 1_000)]);
    expect(h.state().mode).toBe(to);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toEqual([from === 'LIVE' ? 'MODE_CHANGED' : 'MODE_UNCHANGED']);
  });

  it('T6-02 repeated PAUSE in EXIT_ONLY: mode unchanged, 0 writes, MODE_UNCHANGED ×3', async () => {
    const h = await makeEngine({ seed: seedState({ mode: 'EXIT_ONLY' }) });
    await h.run([op('PAUSE', T0 + 1_000), op('PAUSE', T0 + 2_000), op('PAUSE', T0 + 3_000)]);
    expect(h.state().mode).toBe('EXIT_ONLY');
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.codes()).toEqual(['MODE_UNCHANGED', 'MODE_UNCHANGED', 'MODE_UNCHANGED']);
  });

  it('T6-03 OFF emits nothing: open buy + triggering book + crossing (+ PAUSE/STOP) ⇒ 0 writes, not even a cancel', async () => {
    const h = await makeEngine({ seed: openBuyAndHeld('OFF') });
    await h.run([op('PAUSE', T0 + 500), op('STOP', T0 + 600), ...stimuli(T0 + 1_000)]);
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.state().mode).toBe('OFF');
    expect(h.codes()).toEqual(expect.arrayContaining(['MODE_BLOCKS_BUY', 'MODE_BLOCKS_SELL']));
  });

  it('T6-04 DEMO never emits a PRODUCTION write', async () => {
    const h = await makeEngine({ seed: openBuyAndHeld('DEMO') });
    await h.run([op('PAUSE', T0 + 500), op('STOP', T0 + 600), ...stimuli(T0 + 1_000)]);
    expect(h.adapter.writeLog.filter((c) => c.ledger === 'PRODUCTION')).toEqual([]);
    expect(h.adapter.writeLog).toEqual([]); // demo-ledger trading itself is not implemented (A13)
    expect(h.state().mode).toBe('DEMO');
  });

  it('T6-05 STOPPING only cancels the existing order: no BUY, no SELL; → OFF once nothing is open', async () => {
    const h = await makeEngine({ seed: openBuyAndHeld('LIVE') });
    await h.run([op('STOP', T0 + 500), ...stimuli(T0 + 1_000)]);
    expect(h.adapter.writeLog).toEqual([
      expect.objectContaining({
        type: 'CANCEL_ORDER',
        orderId: 'seed-ord-A',
        reason: 'STOPPING_CANCEL',
        ledger: 'PRODUCTION',
      }),
    ]);
    expect(h.state().mode).toBe('STOPPING');
    expect(h.codes()).toEqual(expect.arrayContaining(['MODE_BLOCKS_BUY', 'MODE_BLOCKS_SELL']));

    await h.run([terminal('seed-ord-A', 0, T0 + 3_000)]);
    expect(h.state().mode).toBe('OFF');
    expect(h.adapter.writeLog).toHaveLength(1);
  });

  it('T6-06 EXIT_ONLY cancels the pending buy and keeps the latched exit; no BUY', async () => {
    const h = await makeEngine({ seed: openBuyAndHeld('LIVE') });
    await h.run([op('PAUSE', T0 + 500), ...stimuli(T0 + 1_000)]);
    expect(h.adapter.writeLog).toEqual([
      expect.objectContaining({ type: 'CANCEL_ORDER', orderId: 'seed-ord-A', reason: 'EXIT_ONLY_CANCEL_PENDING_BUY' }),
      expect.objectContaining({ type: 'PLACE_ORDER', side: 'SELL', ticker: 'P', qty: 6, limitPriceCents: 76 }),
    ]);
    expect(h.places().filter((c) => c.side === 'BUY')).toEqual([]);
    expect(h.codes()).toContain('MODE_BLOCKS_BUY');
  });

  it('T6-07 loss equality halts: 50 000 + 0 − 40 000 − 7 500 = 2 500 ≥ 2 500 ⇒ LIVE → EXIT_ONLY', async () => {
    const h = await makeEngine({ seed: lossSeed() });
    await h.run([valuation(7_500, T0 + 1_000)]);
    const s = h.state();
    expect(dailyLossCents(s)).toBe(2_500);
    expect(s.riskHalt).toEqual({ halted: true, atMs: T0 + 1_000, lossCents: 2_500 });
    expect(s.mode).toBe('EXIT_ONLY');
    expect(h.codes()).toEqual(['LOSS_EVALUATED', 'HALT_TRIGGERED', 'MODE_CHANGED']);
  });

  it('T6-08 below the threshold (loss 2 400) does not halt', async () => {
    const h = await makeEngine({ seed: lossSeed() });
    await h.run([valuation(7_600, T0 + 1_000)]);
    const s = h.state();
    expect(h.audit().at(-1)).toMatchObject({
      code: 'LOSS_EVALUATED',
      detail: { dailyLossCents: 2_400, haltThresholdCents: 2_500 },
    });
    expect(s.riskHalt.halted).toBe(false);
    expect(s.mode).toBe('LIVE');
  });

  it('T6-09 an allocation cannot hide a loss: +10 000 (C 50 000, F 10 000) then L 7 500 ⇒ loss 2 500 ⇒ halt', async () => {
    const h = await makeEngine({ seed: lossSeed() });
    await h.run([flow(10_000, T0 + 500), valuation(7_500, T0 + 1_000)]);
    const s = h.state();
    expect(s.ledger).toMatchObject({ cashCents: 50_000, externalNetFlowsCents: 10_000 });
    expect(dailyLossCents(s)).toBe(2_500);
    expect(s.riskHalt.halted).toBe(true);
  });

  it('T6-10 halt blocks buys (RISK_HALTED), keeps the latched exit, never liquidates an untriggered position', async () => {
    const latched = seedPosition({ ticker: 'L', gameId: 'G5', owned: 6, costCents: 480, feesCents: 6 });
    const seed = {
      ...seedState({
        mode: 'EXIT_ONLY',
        positions: [
          { ...latched, exit: { ...latched.exit, state: 'LATCHED' as const, latchedAtMs: T0 } },
          seedPosition({ ticker: 'U', gameId: 'G6', owned: 6, costCents: 480, feesCents: 6 }),
        ],
      }),
      riskHalt: { halted: true, atMs: T0, lossCents: 2_500 },
    };
    const h = await makeEngine({ seed });
    await h.run([
      ...stimuli(T0 + 1_000).slice(0, 3), // crossing on C
      book({ ticker: 'L', gameId: 'G5', at: T0 + 2_500, yes: [[80, 10]], no: [[20, 10]] }),
      book({ ticker: 'U', gameId: 'G6', at: T0 + 2_600, yes: [[79, 10]], no: [[20, 10]] }),
    ]);
    expect(h.places()).toEqual([expect.objectContaining({ side: 'SELL', ticker: 'L', qty: 6, limitPriceCents: 78 })]);
    expect(h.audit().find((a) => a.kind === 'SKIP')?.code).toBe('RISK_HALTED');
    expect(h.state().positions.U).toMatchObject({ ownedQty: 6, exit: { state: 'WATCHING', latchedAtMs: null } });
  });

  it('T6-11 the halt is sticky: save/load, price recovery, deposit and RESUME all leave it set', async () => {
    const h = await makeEngine({ seed: lossSeed(), store: await tempJsonStore() });
    await h.run([valuation(7_500, T0 + 1_000)]);
    await h.engine.save();
    const r = await h.restart(T0 + 5_000);
    expect(r.state().riskHalt.halted).toBe(true);
    await r.run([valuation(20_000, T0 + 6_000), flow(10_000, T0 + 7_000), op('RESUME', T0 + 8_000)]);
    const s = r.state();
    expect(s.riskHalt).toEqual({ halted: true, atMs: T0 + 1_000, lossCents: 2_500 });
    expect(s.mode).toBe('EXIT_ONLY');
    expect(r.codes().at(-1)).toBe('RESUME_REJECTED');
    expect(r.adapter.writeLog).toEqual([]);
  });

  it.each(['OFF', 'DEMO', 'STOPPING'] as const)(
    'T6-12 halt in %s: riskHalt set, mode unchanged, no new write permission',
    async (mode) => {
      const h = await makeEngine({ seed: lossSeed({ mode }) });
      await h.run([valuation(7_500, T0 + 1_000), ...stimuli(T0 + 2_000)]);
      const s = h.state();
      expect(s.riskHalt.halted).toBe(true);
      expect(s.mode).toBe(mode);
      expect(h.adapter.writeLog).toEqual([]);
      expect(h.codes()).not.toContain('MODE_CHANGED');
    },
  );
});
