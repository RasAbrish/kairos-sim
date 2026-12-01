import type { EngineState, PlaceOrderCommand, SubmitAck } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { pendingEntrySlots, reservedCents, ScriptedExchangeAdapter } from '../../src/index.ts';
import { book, fill, T0, terminal, trade, unknown } from '../helpers/builders.ts';
import { makeEngine } from '../helpers/harness.ts';
import { refBook, seedOpenSell, seedPosition, seedState } from '../helpers/seeds.ts';

const happyPath = () => [
  trade({ price: 79, at: T0 + 1_000 }),
  book({ at: T0 + 4_500 }),
  trade({ price: 80, at: T0 + 5_000 }),
];

const ledgerView = (s: Readonly<EngineState>) => ({
  ledger: s.ledger,
  day: s.day,
  intents: s.intents,
  positions: s.positions,
  appliedFillIds: s.streams.appliedFillIds,
});

describe('admission guards (R-ENT-06 order, one reason each)', () => {
  it.each([
    ['R-MOD-02 mode EXIT_ONLY', seedState({ mode: 'EXIT_ONLY' }), 'MODE_BLOCKS_BUY'],
    ['R-MOD-07 risk halted', { ...seedState(), riskHalt: { halted: true, atMs: T0, lossCents: 2_500 } }, 'RISK_HALTED'],
    [
      'R-REC-03 recovery gate',
      { ...seedState(), recovery: { resumeRequired: true, reason: 'restart' } },
      'RECOVERY_RESUME_REQUIRED',
    ],
    ['06 §6.7 missing baseline', seedState({ day: { status: 'MISSING' } }), 'MISSING_DAY_BASELINE'],
  ] as const)('%s ⇒ %s, cooldown, no order', async (_label, seed, code) => {
    const h = await makeEngine({ seed });
    await h.run(happyPath());
    expect(h.adapter.writeLog).toEqual([]);
    expect(h.audit().find((a) => a.kind === 'SKIP')?.code).toBe(code);
    expect(h.codes()).toContain('COOLDOWN_STARTED');
  });

  it('R-ENT-02 no book ⇒ BOOK_MISSING; a 2001 ms old book ⇒ BOOK_STALE', async () => {
    const missing = await makeEngine();
    await missing.run([trade({ price: 79, at: T0 + 1_000 }), trade({ price: 80, at: T0 + 5_000 })]);
    expect(missing.codes()).toContain('BOOK_MISSING');

    const stale = await makeEngine();
    await stale.run([
      trade({ price: 79, at: T0 + 1_000 }),
      book({ at: T0 + 2_999 }),
      trade({ price: 80, at: T0 + 5_000 }),
    ]);
    expect(stale.audit().find((a) => a.kind === 'SKIP')).toMatchObject({
      code: 'BOOK_STALE',
      detail: { ageMs: 2_001 },
    });
    expect(stale.adapter.writeLog).toEqual([]);
  });

  it('A18 cold start without a seed is OFF with a MISSING baseline', async () => {
    const { Engine, ManualClock, MemoryStore } = await import('../../src/index.ts');
    const { DEFAULT_CONFIG } = await import('@kairos/contracts');
    const engine = await Engine.create({
      config: DEFAULT_CONFIG,
      clock: new ManualClock(T0),
      adapter: new ScriptedExchangeAdapter(),
      store: new MemoryStore(),
    });
    expect(engine.getState()).toMatchObject({ mode: 'OFF', day: { status: 'MISSING', utcDate: '2026-01-01' } });
  });
});

describe('submit results (A19)', () => {
  it('A19 a rejected ack is a confirmed zero-fill: close, release 486, free slot, cooldown', async () => {
    const h = await makeEngine({
      script: { defaultBehavior: 'NONE', rules: [{ match: { side: 'BUY' }, ack: { accepted: false }, then: [] }] },
    });
    await h.run(happyPath());
    const s = h.state();
    expect(h.places()).toHaveLength(1);
    expect(s.intents['int-000001']?.status).toBe('CLOSED');
    expect(reservedCents(s)).toBe(0);
    expect(pendingEntrySlots(s)).toBe(0);
    expect(h.codes()).toEqual(
      expect.arrayContaining(['ACKED', 'RESERVATION_RELEASED', 'SLOT_RELEASED', 'COOLDOWN_STARTED']),
    );
  });

  it('A19 a submit that throws marks the intent UNKNOWN, keeps 486 reserved, requests a read-only reconcile', async () => {
    class FailingAdapter extends ScriptedExchangeAdapter {
      override async submit(cmd: PlaceOrderCommand): Promise<SubmitAck> {
        await super.submit(cmd);
        throw new Error('connection reset');
      }
    }
    const { Engine, ManualClock, MemoryStore } = await import('../../src/index.ts');
    const { DEFAULT_CONFIG } = await import('@kairos/contracts');
    const clock = new ManualClock(T0);
    const adapter = new FailingAdapter();
    const engine = await Engine.create({
      config: DEFAULT_CONFIG,
      clock,
      adapter,
      store: new MemoryStore(),
      initialState: seedState(),
    });
    for (const e of happyPath()) {
      clock.set(e.receivedAtMs);
      await engine.handle(e);
    }
    const s = engine.getState();
    expect(s.intents['int-000001']?.status).toBe('UNKNOWN');
    expect(reservedCents(s)).toBe(486);
    expect(adapter.reconcileLog).toEqual([expect.objectContaining({ type: 'RECONCILE_ORDER', orderId: 'ord-000001' })]);
    expect(adapter.writeLog).toHaveLength(1); // never resent
  });
});

describe('fill / outcome reconciliation edge cases (R-LED-03, A20)', () => {
  const admitted = async () => {
    const h = await makeEngine();
    await h.run(happyPath());
    return h;
  };

  it.each([
    ['unknown orderId', fill({ orderId: 'ord-999999', qty: 1, at: T0 + 5_100 })],
    ['side mismatch', fill({ orderId: 'ord-000001', qty: 1, side: 'SELL', at: T0 + 5_100 })],
    ['over-fill beyond planned 6', fill({ orderId: 'ord-000001', qty: 7, at: T0 + 5_100 })],
    ['price through the 80¢ limit', fill({ orderId: 'ord-000001', qty: 1, price: 81, at: T0 + 5_100 })],
  ])('A20 %s is INVALID_EVENT and changes nothing', async (_label, bad) => {
    const h = await admitted();
    const before = ledgerView(h.state());
    await h.run([bad]);
    expect(h.audit().at(-1)).toMatchObject({ kind: 'EVENT_REJECTED', code: 'INVALID_EVENT' });
    expect(ledgerView(h.state())).toEqual(before);
  });

  it.each([
    ['cumulative above planned', terminal('ord-000001', 7, T0 + 5_200)],
    ['unknown orderId', terminal('ord-999999', 0, T0 + 5_200)],
  ])('A20 TERMINAL with %s is INVALID_EVENT; reservation kept', async (_label, bad) => {
    const h = await admitted();
    await h.run([bad]);
    expect(h.codes().at(-1)).toBe('INVALID_EVENT');
    expect(reservedCents(h.state())).toBe(486);
  });

  it('A20 TERMINAL below verified fills, and outcomes for a closed intent, are rejected', async () => {
    const h = await admitted();
    await h.run([fill({ orderId: 'ord-000001', qty: 2, at: T0 + 5_100 }), terminal('ord-000001', 1, T0 + 5_200)]);
    expect(h.codes().at(-1)).toBe('INVALID_EVENT');
    await h.run([terminal('ord-000001', 2, T0 + 5_300), { ...unknown('ord-000001', T0 + 5_400) }]);
    expect(h.state().intents['int-000001']?.status).toBe('CLOSED');
    expect(h.codes().at(-1)).toBe('INVALID_EVENT');
  });

  it('R-LED-03 terminal before fill: release 324 now, hold 162 until the fill, then CLOSED', async () => {
    const h = await admitted();
    await h.run([terminal('ord-000001', 2, T0 + 5_200)]);
    let s = h.state();
    expect(s.intents['int-000001']?.status).toBe('TERMINAL_AWAITING_FILLS');
    expect(h.audit().at(-1)?.detail.releasedCents).toBe(324);
    expect(reservedCents(s)).toBe(162);
    expect(pendingEntrySlots(s)).toBe(1); // slot held until the in-transit fill is verified

    await h.run([fill({ orderId: 'ord-000001', qty: 2, price: 80, fee: 2, at: T0 + 5_150, recvAt: T0 + 5_300 })]);
    s = h.state();
    expect(s.intents['int-000001']?.status).toBe('CLOSED');
    expect(reservedCents(s)).toBe(0);
    expect(s.day.filledBuysToday).toBe(1);
    expect(s.positions.A?.ownedQty).toBe(2);
  });

  it('R-LED-03 cheaper in-transit fill: the unused remainder is released on close', async () => {
    const h = await admitted();
    await h.run([
      terminal('ord-000001', 2, T0 + 5_200),
      fill({ orderId: 'ord-000001', qty: 2, price: 78, fee: 2, at: T0 + 5_150, recvAt: T0 + 5_300 }),
    ]);
    expect(h.audit().at(-1)).toMatchObject({ code: 'RESERVATION_RELEASED', detail: { releasedCents: 4 } });
    expect(h.state().ledger.cashCents).toBe(50_000 - 158);
  });

  it('R-SIG-08 an UNKNOWN buy keeps 486 + slot and asks a read-only reconcile', async () => {
    const h = await admitted();
    await h.run([unknown('ord-000001', T0 + 5_200)]);
    const s = h.state();
    expect(s.intents['int-000001']?.status).toBe('UNKNOWN');
    expect(reservedCents(s)).toBe(486);
    expect(pendingEntrySlots(s)).toBe(1);
    expect(h.codes().slice(-2)).toEqual(['UNKNOWN_ORDER_ON_CONTRACT', 'RECONCILE_REQUESTED']);
    expect(h.adapter.reconcileLog).toHaveLength(1);
    expect(h.adapter.writeLog).toHaveLength(1);
  });

  it('A20 a sell fill larger than the owned quantity is rejected', async () => {
    const sell = seedOpenSell({ ticker: 'A', qty: 2, limitPriceCents: 76 });
    const h = await makeEngine({
      seed: seedState({
        positions: [
          seedPosition({ ticker: 'A', owned: 2, entryQty: 6, costCents: 480, feesCents: 6, entryBookId: 'bk-e' }),
        ],
        intents: [sell],
        books: [refBook('bk-e', 'A')],
      }),
    });
    const tooMany = { ...fill({ orderId: sell.orderId, side: 'SELL', qty: 2, price: 78, at: T0 + 100 }), qty: 3 };
    await h.run([tooMany]);
    expect(h.codes()).toEqual(['INVALID_EVENT']);
    expect(h.state().positions.A?.ownedQty).toBe(2);
  });
});
