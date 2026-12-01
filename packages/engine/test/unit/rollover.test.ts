import { DEFAULT_CONFIG, type EngineState } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { dayLimits, reservedCents } from '../../src/index.ts';
import { book, fill, T0, terminal, tick, trade, unknown, valuation } from '../helpers/builders.ts';
import { makeEngine } from '../helpers/harness.ts';
import { refBook, seedOpenBuy, seedPosition, seedState } from '../helpers/seeds.ts';

/*
 * UTC-midnight rollover (06 §6.7, Note B), with the mock's real numbers: an IOC BUY of 6 @ 80¢ (+1¢ fee)
 * reserves 486¢. T0 is 2026-01-01 12:00Z, so MID is 2026-01-02 00:00:00.000Z.
 */
const MID = T0 + 12 * 3_600_000;

// Day 1: an open 6-lot BUY on A with its reservation (486¢) and entry book; D = E0 = C = 50 000¢.
function openBuySeed(): EngineState {
  const buy = seedOpenBuy({ ticker: 'A', plannedQty: 6 });
  return seedState({ intents: [buy.intent], reservations: [buy.reservation], books: [buy.book] });
}

const rolloverEntry = (h: { audit(): readonly { code: string; detail: object }[] }) =>
  h.audit().find((a) => a.code === 'DAY_ROLLOVER');

describe('UTC-midnight rollover (06 §6.7)', () => {
  it('Note B main path: day-1 fill counts on day 1; the post-midnight fill debits day 2 without a new slot', async () => {
    const h = await makeEngine({ seed: openBuySeed() });
    await h.run([
      // Fill A: 2 × 80¢ + 2¢ = 162¢, executed and verified just before midnight.
      fill({ orderId: 'seed-ord-A', qty: 2, at: MID - 600, recvAt: MID - 500 }),
      valuation(162, MID - 300),
      tick(MID),
    ]);
    expect(rolloverEntry(h)?.detail).toMatchObject({
      closedUtcDate: '2026-01-01',
      closedFilledBuys: 1,
      closedGrossBuySpendCents: 162,
      utcDate: '2026-01-02',
      status: 'VERIFIED',
      openingCashD: 49_838,
      openingEquityE0: 50_000,
      carriedReservedCents: 324,
    });
    // New D = C = 50 000 − 162 (the 324¢ reservation never debits C); 1 % limit = ⌊498.38⌋ = 498¢.
    expect(dayLimits(h.state().day, DEFAULT_CONFIG).perBuyLimitCents).toBe(498);
    expect(h.state().day).toMatchObject({ filledBuysToday: 0, grossBuySpendCents: 0 });

    // Fill B: 4 × 80¢ + 4¢ = 324¢ executed after midnight, received 2 s later; then TERMINAL.
    await h.run([
      fill({ orderId: 'seed-ord-A', qty: 4, at: MID + 100, recvAt: MID + 2_000 }),
      terminal('seed-ord-A', 6, MID + 2_100),
    ]);
    expect(h.state().day).toMatchObject({ openingCashD: 49_838, filledBuysToday: 0, grossBuySpendCents: 324 });
    expect(h.state().ledger.cashCents).toBe(49_514);
    expect(reservedCents(h.state())).toBe(0);
    expect(h.state().intents['seed-int-A']?.firstFillUtcDate).toBe('2026-01-01');
  });

  it('Note B alternate: TERMINAL after midnight with only fill A releases the remaining 324¢', async () => {
    const h = await makeEngine({ seed: openBuySeed() });
    await h.run([
      fill({ orderId: 'seed-ord-A', qty: 2, at: MID - 600, recvAt: MID - 500 }),
      valuation(162, MID - 300),
      tick(MID),
      terminal('seed-ord-A', 2, MID + 100),
    ]);
    expect(reservedCents(h.state())).toBe(0);
    expect(h.state().ledger.cashCents).toBe(49_838);
    expect(h.state().day).toMatchObject({ openingCashD: 49_838, filledBuysToday: 0, grossBuySpendCents: 0 });
  });

  it('Q3: a fill executed before midnight but received after the rollover stays on the closed day', async () => {
    const h = await makeEngine({ seed: openBuySeed() });
    await h.run([
      valuation(0, MID - 300),
      tick(MID),
      fill({ orderId: 'seed-ord-A', qty: 6, at: MID - 100, recvAt: MID + 500 }),
    ]);
    const buyFill = h.audit().find((a) => a.code === 'BUY_FILL');
    expect(buyFill?.detail).toMatchObject({ attributedUtcDate: '2026-01-01' });
    expect(h.state().day).toMatchObject({ utcDate: '2026-01-02', filledBuysToday: 0, grossBuySpendCents: 0 });
    expect(h.state().ledger.cashCents).toBe(50_000 - 486);
  });

  it('A32: no fresh L at midnight ⇒ MISSING baseline: entries blocked all day, exits continue', async () => {
    const position = seedPosition({ ticker: 'P', owned: 6, costCents: 480, feesCents: 6, entryBookId: 'bk-P-entry' });
    const seed = seedState({ positions: [position], books: [refBook('bk-P-entry', 'P')] });
    const h = await makeEngine({ seed });
    await h.run([
      tick(MID),
      // New day: a valid crossing on A is refused …
      trade({ price: 79, at: MID + 1_000 }),
      book({ at: MID + 4_500 }),
      trade({ price: 80, at: MID + 5_000 }),
      // … but the held position's stop still fires and sells (78¢ × 6 = 468 < 474).
      book({ ticker: 'P', at: MID + 6_000, yes: [[78, 10]] }),
    ]);
    expect(rolloverEntry(h)?.detail).toMatchObject({ status: 'MISSING', reason: 'no valuation L' });
    expect(h.audit().find((a) => a.kind === 'SKIP')?.code).toBe('MISSING_DAY_BASELINE');
    expect(h.places().map((c) => `${c.side} ${c.ticker}`)).toEqual(['SELL P']);
  });

  it('A32: an UNKNOWN order at midnight makes the baseline MISSING even with a fresh L', async () => {
    const h = await makeEngine({ seed: openBuySeed() });
    await h.run([unknown('seed-ord-A', MID - 1_000), valuation(0, MID - 300), tick(MID)]);
    expect(rolloverEntry(h)?.detail).toMatchObject({ status: 'MISSING', reason: '1 UNKNOWN order(s)' });
    expect(h.state().day.status).toBe('MISSING');
  });

  it('a MISSING day stays MISSING until the next midnight, which verifies again when L is fresh', async () => {
    const h = await makeEngine();
    await h.run([tick(MID), valuation(0, MID + 10_000), tick(MID + 20_000)]);
    expect(h.state().day).toMatchObject({ utcDate: '2026-01-02', status: 'MISSING' });
    const NEXT = MID + 24 * 3_600_000;
    await h.run([valuation(0, NEXT - 300), tick(NEXT)]);
    expect(h.state().day).toMatchObject({ utcDate: '2026-01-03', status: 'VERIFIED', openingCashD: 50_000 });
  });

  it('R-MOD-07: the risk halt survives the rollover; F resets because E0 already includes it', async () => {
    const seed = {
      ...seedState({ externalNetFlowsCents: 10_000 }),
      riskHalt: { halted: true, atMs: T0, lossCents: 2_500 },
    };
    const h = await makeEngine({ seed });
    await h.run([valuation(0, MID - 300), tick(MID)]);
    expect(h.state().riskHalt.halted).toBe(true);
    expect(h.state().ledger.externalNetFlowsCents).toBe(0);
    expect(h.state().day.status).toBe('VERIFIED');
    await h.run([
      trade({ price: 79, at: MID + 1_000 }),
      book({ at: MID + 4_500 }),
      trade({ price: 80, at: MID + 5_000 }),
    ]);
    expect(h.audit().find((a) => a.kind === 'SKIP')?.code).toBe('RISK_HALTED');
    expect(h.adapter.writeLog).toEqual([]);
  });

  it('same-day events never roll over, and a day with no events in between jumps straight to today', async () => {
    const h = await makeEngine();
    await h.run([tick(MID - 1)]);
    expect(rolloverEntry(h)).toBeUndefined();
    await h.run([tick(MID + 3 * 24 * 3_600_000)]);
    const rolls = h.audit().filter((a) => a.code === 'DAY_ROLLOVER');
    expect(rolls.map((r) => [r.detail.closedUtcDate, r.detail.utcDate])).toEqual([['2026-01-01', '2026-01-05']]);
    expect(h.state().day.utcDate).toBe('2026-01-05');
  });
});
