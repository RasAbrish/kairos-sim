import type { AdapterScript, PlaceOrderCommand } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { AdmissionGate, ManualClock, MemoryStore, ScriptedExchangeAdapter } from '../../src/index.ts';
import { book, emptyState, T0, trade } from '../helpers/builders.ts';
import { makeEngine } from '../helpers/harness.ts';

const place = (o: Partial<PlaceOrderCommand> = {}): PlaceOrderCommand => ({
  type: 'PLACE_ORDER',
  commandId: 'cmd-000001',
  intentId: 'int-000001',
  orderId: 'ord-000001',
  ledger: 'PRODUCTION',
  ticker: 'A',
  gameId: 'G1',
  side: 'BUY',
  tif: 'IOC',
  limitPriceCents: 80,
  qty: 6,
  issuedAtMs: T0,
  ...o,
});

describe('AdmissionGate (R-ENT-06)', () => {
  it('runs tasks strictly one at a time in call order', async () => {
    const gate = new AdmissionGate();
    const log: string[] = [];
    let release: () => void = () => {};
    const first = gate.runExclusive(async () => {
      log.push('a:start');
      await new Promise<void>((r) => {
        release = r;
      });
      log.push('a:end');
    });
    const second = gate.runExclusive(async () => {
      log.push('b');
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['a:start']);
    release();
    await Promise.all([first, second]);
    expect(log).toEqual(['a:start', 'a:end', 'b']);
  });

  it('a failing task rejects its caller but does not block the next one', async () => {
    const gate = new AdmissionGate();
    await expect(gate.runExclusive(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(gate.runExclusive(async () => 42)).resolves.toBe(42);
  });
});

describe('ManualClock and MemoryStore', () => {
  it('R-EVT-06 the injected clock only moves when told to, never backwards', () => {
    const c = new ManualClock(T0);
    c.advance(500);
    expect(c.now()).toBe(T0 + 500);
    expect(() => c.set(T0)).toThrow(/backwards/);
  });

  it('MemoryStore keeps an isolated copy of what was saved', async () => {
    const store = new MemoryStore();
    expect(await store.load()).toBeNull();
    const s = emptyState();
    await store.save(s);
    s.ledger.cashCents = 1;
    expect((await store.load())?.ledger.cashCents).toBe(50_000);
    expect(store.peek()?.ledger.cashCents).toBe(50_000);
    expect(store.saveCount).toBe(1);
  });
});

describe('ScriptedExchangeAdapter (04 §4.3)', () => {
  const script: AdapterScript = {
    defaultBehavior: 'NONE',
    rules: [
      {
        match: { side: 'BUY', nth: 2 },
        then: [{ do: 'UNKNOWN', afterMs: 50 }],
      },
      {
        match: { side: 'BUY' },
        then: [
          { do: 'FILL', qty: 2, priceCents: 79, afterMs: 100, receivedDelayMs: 20 },
          { do: 'TERMINAL', cumulativeFilledQty: 2, afterMs: 200 },
          { do: 'DUPLICATE_LAST_FILL', afterMs: 300 },
        ],
      },
    ],
  };

  it('R-LED-01 submit records the write and returns an ACK only; follow-ups are scheduled, deterministic ids', async () => {
    const a = new ScriptedExchangeAdapter({ script });
    expect(await a.submit(place())).toEqual({ orderId: 'ord-000001', accepted: true });
    expect(a.writeLog).toHaveLength(1);
    expect(a.nextDueAt()).toBe(T0 + 120);
    expect(a.takeDue(T0 + 99)).toEqual([]);
    const due = a.takeDue(T0 + 300);
    expect(due.map((e) => [e.kind, e.receivedAtMs])).toEqual([
      ['FILL', T0 + 120],
      ['ORDER_OUTCOME', T0 + 200],
      ['FILL', T0 + 300],
    ]);
    expect(due[0]).toMatchObject({ fillId: 'ord-000001-f1', executedAtMs: T0 + 100, feeCents: 2 });
    expect(due[2]).toMatchObject({ fillId: 'ord-000001-f1' }); // duplicate of the last fill
    expect(a.nextDueAt()).toBeNull();
  });

  it('nth matches the n-th order matching the filter; reconcile is not a write', async () => {
    const a = new ScriptedExchangeAdapter({ script });
    await a.submit(place());
    a.takeDue(Number.MAX_SAFE_INTEGER);
    await a.submit(place({ orderId: 'ord-000002', issuedAtMs: T0 + 1_000 }));
    expect(a.takeDue(T0 + 2_000)).toEqual([
      {
        kind: 'ORDER_OUTCOME',
        id: 'ord-000002-o1',
        orderId: 'ord-000002',
        status: 'UNKNOWN',
        receivedAtMs: T0 + 1_050,
      },
    ]);
    await a.reconcile({ type: 'RECONCILE_ORDER', commandId: 'cmd-9', orderId: 'ord-000002', issuedAtMs: T0 });
    expect(a.writeLog).toHaveLength(2);
    expect(a.reconcileLog).toHaveLength(1);
  });

  it('FULL_FILL_AT_LIMIT default: the harness feeds the scheduled fill + terminal back into the engine', async () => {
    const h = await makeEngine({ script: { defaultBehavior: 'FULL_FILL_AT_LIMIT', rules: [] } });
    await h.run([
      trade({ price: 79, at: T0 + 1_000 }),
      book({ at: T0 + 4_500 }),
      trade({ price: 80, at: T0 + 5_000 }),
      book({ at: T0 + 6_000 }), // any later event lets the due fill/terminal arrive first
    ]);
    const s = h.state();
    expect(s.positions.A).toMatchObject({ ownedQty: 6, stopRef: { proceedsCents: 474, qty: 6 } });
    expect(s.intents['int-000001']?.status).toBe('CLOSED');
    expect(s.ledger.cashCents).toBe(49_514);
  });
});
