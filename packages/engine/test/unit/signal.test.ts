import { DEFAULT_CONFIG, type SignalState, type TradeEvent } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { expireCooldown, initialSignal, onTrade, type SignalStep, startCooldown } from '../../src/core/signal.ts';
import { deepFreeze, T0, trade } from '../helpers/builders.ts';

/** Feed accepted trades in order (now = executedAt = receivedAt); return every step. */
function feed(trades: TradeEvent[], start?: SignalState): SignalStep[] {
  const steps: SignalStep[] = [];
  let s = start;
  for (const t of trades) {
    const r = onTrade(s === undefined ? undefined : deepFreeze(s), t, DEFAULT_CONFIG, t.receivedAtMs);
    steps.push(r);
    s = r.signal;
  }
  return steps;
}
const codes = (steps: SignalStep[]) => steps.map((s) => s.audit?.code ?? null);
const last = (steps: SignalStep[]): SignalStep => {
  const s = steps.at(-1);
  if (!s) throw new Error('no steps');
  return s;
};

/** Signal after T1-11: low 79 @+1000, crossing @+5000 skipped at +5000 ⇒ cooldown until +65000. */
function afterSkip(): SignalState {
  const consumed = last(feed([trade({ price: 79, at: T0 + 1_000 }), trade({ price: 80, at: T0 + 5_000 })])).signal;
  return startCooldown(consumed, T0 + 5_000, DEFAULT_CONFIG);
}

describe('signal: arm and cross (R-SIG-01..05)', () => {
  it('R-SIG-01 a ≤79 trade arms for 60 s from execution time (T1-01 vector)', () => {
    const [s] = feed([trade({ price: 79, at: T0 + 1_000 })]);
    expect(s?.audit).toEqual({ code: 'ARMED', detail: { priceCents: 79, armExpiresAtMs: T0 + 61_000 } });
    expect(s?.signal).toMatchObject({ phase: 'ARMED', armedAtMs: T0 + 1_000, armExpiresAtMs: T0 + 61_000 });
  });

  it('R-SIG-03 79 → 80 inside the window is a crossing that consumes the arm once (T1-01 vector)', () => {
    const steps = feed([trade({ price: 79, at: T0 + 1_000 }), trade({ price: 80, at: T0 + 5_000 })]);
    expect(last(steps)).toMatchObject({
      crossing: true,
      signal: { phase: 'CONSUMED', lastTradePriceCents: 80 },
      audit: { code: 'CROSSING', detail: { prevCents: 79, nowCents: 80 } },
    });
  });

  it('R-SIG-05 already-high startup cannot trigger: 85 then 80 (T1-02 vector)', () => {
    const steps = feed([trade({ price: 85, at: T0 + 1_000 }), trade({ price: 80, at: T0 + 2_000 })]);
    expect(codes(steps)).toEqual(['STARTUP_HIGH', 'NOT_ARMED']);
    expect(steps.some((s) => s.crossing)).toBe(false);
  });

  it('R-SIG-05 a startup high does not block a later low from arming (representative trace)', () => {
    const steps = feed([trade({ price: 85, at: T0 + 500 }), trade({ price: 79, at: T0 + 1_000 })]);
    expect(codes(steps)).toEqual(['STARTUP_HIGH', 'ARMED']);
  });

  it('R-SIG-04 crossing exactly at expiry (+60000) is valid (T1-04 vector)', () => {
    const steps = feed([trade({ price: 79, at: T0 + 1_000 }), trade({ price: 80, at: T0 + 61_000 })]);
    expect(last(steps).crossing).toBe(true);
  });

  it('R-SIG-04 crossing 1 ms after expiry is ARM_EXPIRED (T1-03 vector)', () => {
    const steps = feed([trade({ price: 79, at: T0 + 1_000 }), trade({ price: 80, at: T0 + 61_001 })]);
    expect(last(steps)).toMatchObject({ crossing: false, signal: { phase: 'IDLE' }, audit: { code: 'ARM_EXPIRED' } });
  });

  it('R-SIG-02 a newer low renews the window: expiry → +110000, crossing at +100500 valid (T1-05 vector)', () => {
    const steps = feed([
      trade({ price: 79, at: T0 + 1_000 }),
      trade({ price: 78, at: T0 + 50_000 }),
      trade({ price: 80, at: T0 + 100_500 }),
    ]);
    expect(codes(steps)).toEqual(['ARMED', 'ARM_RENEWED', 'CROSSING']);
    expect(steps[1]?.signal.armExpiresAtMs).toBe(T0 + 110_000);
    expect(last(steps).crossing).toBe(true);
  });

  it('R-SIG-01 a low after an expired arm starts a fresh arm', () => {
    const steps = feed([trade({ price: 79, at: T0 + 1_000 }), trade({ price: 78, at: T0 + 70_000 })]);
    expect(last(steps)).toMatchObject({ audit: { code: 'ARMED' }, signal: { armExpiresAtMs: T0 + 130_000 } });
  });
});

describe('signal: consumption and cooldown (R-SIG-06, R-SIG-07)', () => {
  it('R-SIG-06 a consumed crossing cannot fire again on later lows/highs', () => {
    const steps = feed([
      trade({ price: 79, at: T0 + 1_000 }),
      trade({ price: 80, at: T0 + 5_000 }),
      trade({ price: 79, at: T0 + 6_000 }),
      trade({ price: 80, at: T0 + 7_000 }),
    ]);
    expect(steps.filter((s) => s.crossing)).toHaveLength(1);
    expect(last(steps).audit?.code).toBe('SIGNAL_CONSUMED');
  });

  it('R-SIG-07 skip at +5000 starts a 60 s cooldown until +65000 and requires a new low (T1-11 vector)', () => {
    expect(afterSkip()).toMatchObject({
      phase: 'COOLDOWN',
      cooldownUntilMs: T0 + 65_000,
      needsNewLow: true,
      armedAtMs: null,
      armExpiresAtMs: null,
    });
  });

  it('R-SIG-07 no revival inside cooldown: 79 @+6500 then 80 @+7000 (T1-12 vector)', () => {
    const steps = feed([trade({ price: 79, at: T0 + 6_500 }), trade({ price: 80, at: T0 + 7_000 })], afterSkip());
    expect(codes(steps)).toEqual(['NEEDS_NEW_LOW', 'COOLDOWN_ACTIVE']);
    expect(steps.some((s) => s.crossing)).toBe(false);
  });

  it('R-SIG-07 a low inside the cooldown does not count after it ends (T1-14 vector)', () => {
    const steps = feed([trade({ price: 79, at: T0 + 64_000 }), trade({ price: 80, at: T0 + 66_000 })], afterSkip());
    expect(codes(steps)).toEqual(['NEEDS_NEW_LOW', 'NEEDS_NEW_LOW']);
    expect(steps.some((s) => s.crossing)).toBe(false);
  });

  it('R-SIG-07 a new low at cooldownUntil re-arms; the next crossing fires (T1-13 vector)', () => {
    const steps = feed([trade({ price: 79, at: T0 + 65_000 }), trade({ price: 80, at: T0 + 70_500 })], afterSkip());
    expect(codes(steps)).toEqual(['ARMED', 'CROSSING']);
    expect(last(steps).crossing).toBe(true);
    expect(steps[0]?.signal.needsNewLow).toBe(false);
  });

  it('A3 a low executed before cooldownUntil but received after it is still not a new low', () => {
    const late = trade({ price: 79, at: T0 + 64_500, recvAt: T0 + 65_500 });
    const [s] = feed([late], afterSkip());
    expect(s).toMatchObject({ crossing: false, signal: { phase: 'IDLE' }, audit: { code: 'NEEDS_NEW_LOW' } });
  });

  it('R-SIG-07 cooldown expiry is inclusive at cooldownUntil and keeps needsNewLow', () => {
    const cd = afterSkip();
    expect(expireCooldown(cd, T0 + 64_999).phase).toBe('COOLDOWN');
    expect(expireCooldown(cd, T0 + 65_000)).toMatchObject({ phase: 'IDLE', needsNewLow: true });
    expect(expireCooldown(initialSignal('A'), T0)).toEqual(initialSignal('A'));
  });

  it('every accepted trade updates the previous price, whatever the phase', () => {
    const [s] = feed([trade({ price: 83, at: T0 + 7_000 })], afterSkip());
    expect(s?.signal).toMatchObject({ lastTradePriceCents: 83, lastTradeExecutedAtMs: T0 + 7_000 });
  });
});

describe('signal: mid-band trades when the low threshold sits below the cross level', () => {
  // With entryLowMaxCents 78, a 79¢ trade is neither a qualifying low nor a crossing.
  const cfg = { ...DEFAULT_CONFIG, entryLowMaxCents: 78 };
  const run = (prices: Array<[number, number]>) => {
    let s: SignalState | undefined;
    return prices.map(([price, at]) => {
      const r = onTrade(s, trade({ price, at: T0 + at }), cfg, T0 + at);
      s = r.signal;
      return r;
    });
  };

  it('R-SIG-01 a mid-band trade neither arms (IDLE) nor renews (ARMED), and is silent', () => {
    const steps = run([
      [79, 1_000],
      [78, 2_000],
      [79, 3_000],
    ]);
    expect(steps.map((s) => s.audit?.code ?? null)).toEqual([null, 'ARMED', null]);
    expect(steps[2]?.signal).toMatchObject({ phase: 'ARMED', armExpiresAtMs: T0 + 62_000, lastTradePriceCents: 79 });
  });

  it('R-SIG-03 a mid-band trade still counts as "previous < 80" for the crossing', () => {
    const steps = run([
      [78, 1_000],
      [79, 2_000],
      [80, 3_000],
    ]);
    expect(steps.at(-1)).toMatchObject({ crossing: true, audit: { detail: { prevCents: 79, nowCents: 80 } } });
  });

  it('R-SIG-04 a mid-band trade after expiry drops the arm silently; a later high is NOT_ARMED', () => {
    const steps = run([
      [78, 1_000],
      [79, 70_000],
      [80, 71_000],
    ]);
    expect(steps.map((s) => s.audit?.code ?? null)).toEqual(['ARMED', null, 'NOT_ARMED']);
    expect(steps[1]?.signal.phase).toBe('IDLE');
    expect(steps.some((s) => s.crossing)).toBe(false);
  });

  it('R-SIG-07 a mid-band trade during cooldown is silent', () => {
    const cd = startCooldown(initialSignal('A'), T0, cfg);
    expect(onTrade(cd, trade({ price: 79, at: T0 + 1_000 }), cfg, T0 + 1_000).audit).toBeNull();
  });
});
