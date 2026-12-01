import { describe, expect, it } from 'vitest';
import { dailyLossCents } from '../../src/index.ts';
import { fill, op, T0, tick, valuation } from '../helpers/builders.ts';
import { makeEngine } from '../helpers/harness.ts';
import { seedOpenBuy, seedOpenSell, seedPosition, seedState } from '../helpers/seeds.ts';

describe('operator transitions (05 §5.5, A10, A11)', () => {
  it('A10 STOP with nothing open goes LIVE → STOPPING → OFF at once', async () => {
    const h = await makeEngine();
    await h.run([op('STOP', T0 + 100)]);
    expect(h.state().mode).toBe('OFF');
    expect(h.audit().map((a) => a.detail.to)).toEqual(['STOPPING', 'OFF']);
  });

  it.each(['OFF', 'DEMO', 'STOPPING'] as const)('A10 STOP in %s is a no-op', async (mode) => {
    const h = await makeEngine({ seed: seedState({ mode }) });
    await h.run([op('STOP', T0 + 100)]);
    expect(h.state().mode).toBe(mode);
    expect(h.codes()).toEqual(['MODE_UNCHANGED']);
  });

  it('A10 STOP cancels SELLs too (§3.4 "all existing"); a TICK settles STOPPING once they close', async () => {
    const sell = seedOpenSell({ ticker: 'P', qty: 6, limitPriceCents: 76 });
    const h = await makeEngine({
      seed: seedState({
        intents: [sell],
        positions: [seedPosition({ ticker: 'P', owned: 6, costCents: 480, feesCents: 6 })],
      }),
    });
    await h.run([op('STOP', T0 + 100)]);
    expect(h.adapter.writeLog).toEqual([
      expect.objectContaining({ type: 'CANCEL_ORDER', orderId: sell.orderId, reason: 'STOPPING_CANCEL' }),
    ]);
    await h.run([tick(T0 + 200)]);
    expect(h.state().mode).toBe('STOPPING'); // still open
  });

  it('A11 RESUME: EXIT_ONLY → LIVE when not halted; LIVE → RESUME_ACCEPTED; OFF stays OFF', async () => {
    const paused = await makeEngine({ seed: seedState({ mode: 'EXIT_ONLY' }) });
    await paused.run([op('RESUME', T0 + 100)]);
    expect(paused.state().mode).toBe('LIVE');

    const live = await makeEngine();
    await live.run([op('RESUME', T0 + 100)]);
    expect(live.codes()).toEqual(['RESUME_ACCEPTED']);

    const off = await makeEngine({ seed: seedState({ mode: 'OFF' }) });
    await off.run([op('RESUME', T0 + 100)]);
    expect(off.state().mode).toBe('OFF');
  });
});

describe('loss halt (R-LED-07, R-MOD-07, A9)', () => {
  it('A9 a stale valuation is audited but never evaluated (no halt even if it would breach)', async () => {
    const h = await makeEngine({ seed: seedState({ cashCents: 40_000 }) });
    await h.run([valuation(0, T0 + 5_000, T0 + 2_999)]);
    expect(h.audit().at(-1)).toMatchObject({ code: 'LOSS_EVALUATED', detail: { evaluated: false, ageMs: 2_001 } });
    expect(h.state().riskHalt.halted).toBe(false);
  });

  it('A9 without any valuation, a fill does not evaluate the loss (L is never assumed)', async () => {
    const buy = seedOpenBuy({ ticker: 'A', plannedQty: 6 });
    const h = await makeEngine({
      seed: seedState({ cashCents: 30_000, intents: [buy.intent], reservations: [buy.reservation], books: [buy.book] }),
    });
    await h.run([fill({ orderId: buy.intent.orderId, qty: 6, price: 80, fee: 6, at: T0 + 1_000 })]);
    expect(dailyLossCents(h.state())).toBeNull();
    expect(h.codes()).not.toContain('LOSS_EVALUATED');
    expect(h.state().riskHalt.halted).toBe(false);
  });

  it('R-LED-07 a fill that moves C past the threshold halts when the valuation is fresh', async () => {
    const buy = seedOpenBuy({ ticker: 'A', plannedQty: 6 });
    const h = await makeEngine({
      seed: seedState({ cashCents: 42_900, intents: [buy.intent], reservations: [buy.reservation], books: [buy.book] }),
    });
    // L 4 700: loss = 50 000 − 42 900 − 4 700 = 2 400 < 2 500 ⇒ no halt yet
    await h.run([valuation(4_700, T0 + 1_000)]);
    expect(h.state().riskHalt.halted).toBe(false);
    // buy fill 2 @80 + 2 fee = 162 ⇒ C 42 738 ⇒ loss 2 562 ≥ 2 500 ⇒ halt; LIVE → EXIT_ONLY
    await h.run([fill({ orderId: buy.intent.orderId, qty: 2, price: 80, fee: 2, at: T0 + 1_500 })]);
    const s = h.state();
    expect(s.riskHalt).toMatchObject({ halted: true, lossCents: 2_562 });
    expect(s.mode).toBe('EXIT_ONLY');
    // R-MOD-02: the still-open buy is cancelled on the way into EXIT_ONLY
    expect(h.adapter.writeLog).toEqual([
      expect.objectContaining({ type: 'CANCEL_ORDER', reason: 'EXIT_ONLY_CANCEL_PENDING_BUY' }),
    ]);
  });

  it('R-MOD-07 an already-halted engine is not re-triggered and keeps its original halt record', async () => {
    const seed = {
      ...seedState({ mode: 'EXIT_ONLY', cashCents: 40_000 }),
      riskHalt: { halted: true, atMs: T0, lossCents: 2_600 },
    };
    const h = await makeEngine({ seed });
    await h.run([valuation(5_000, T0 + 1_000)]);
    expect(h.state().riskHalt).toEqual({ halted: true, atMs: T0, lossCents: 2_600 });
    expect(h.codes()).toEqual(['LOSS_EVALUATED']);
  });
});
