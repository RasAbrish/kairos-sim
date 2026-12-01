import { DEFAULT_CONFIG, type EngineEvent, type EngineState } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { checkHygiene, recordAccepted, SEEN_EVENT_IDS_CAP } from '../../src/core/hygiene.ts';
import {
  book,
  deepFreeze,
  emptyState,
  fill,
  flow,
  op,
  T0,
  terminal,
  tick,
  trade,
  unknown,
  valuation,
} from '../helpers/builders.ts';

const withStreams = (s: Partial<EngineState['streams']>): EngineState => {
  const base = emptyState();
  return deepFreeze({ ...base, streams: { ...base.streams, ...s } });
};

describe('event hygiene (R-EVT-01..05)', () => {
  it('R-EVT-01 duplicate event id is rejected globally (any kind)', () => {
    const s = withStreams({ seenEventIds: ['x'] });
    expect(checkHygiene(s, trade({ price: 80, at: T0, id: 'x' }), DEFAULT_CONFIG, T0)).toMatchObject({
      ok: false,
      auditKind: 'EVENT_REJECTED',
      code: 'DUPLICATE_EVENT',
    });
    expect(checkHygiene(s, { ...op('PAUSE', T0), id: 'x' }, DEFAULT_CONFIG, T0)).toMatchObject({
      code: 'DUPLICATE_EVENT',
    });
  });

  it('R-EVT-02 TRADE seq must strictly increase per ticker (replay seq 2 and older seq 1 rejected)', () => {
    const s = withStreams({ lastTradeSeq: { A: 2 } });
    for (const seq of [2, 1]) {
      expect(checkHygiene(s, trade({ price: 80, at: T0, seq, id: `n${seq}` }), DEFAULT_CONFIG, T0)).toMatchObject({
        code: 'OUT_OF_ORDER',
        detail: { seq, lastSeq: 2 },
      });
    }
    expect(checkHygiene(s, trade({ price: 80, at: T0, seq: 3 }), DEFAULT_CONFIG, T0)).toEqual({ ok: true });
  });

  it('R-EVT-02 streams are independent per ticker and per kind (TRADE vs BOOK)', () => {
    const s = withStreams({ lastTradeSeq: { A: 5 } });
    expect(checkHygiene(s, book({ at: T0, seq: 1 }), DEFAULT_CONFIG, T0)).toEqual({ ok: true });
    expect(checkHygiene(s, trade({ price: 79, at: T0, seq: 1, ticker: 'B' }), DEFAULT_CONFIG, T0)).toEqual({
      ok: true,
    });
  });

  it('R-EVT-03 executedAt in the future is rejected (T1-10 vector: exec +5000, now +4000)', () => {
    const e = trade({ price: 80, at: T0 + 5_000, recvAt: T0 + 4_000 });
    expect(checkHygiene(withStreams({}), e, DEFAULT_CONFIG, T0 + 4_000)).toMatchObject({
      code: 'FUTURE_TIMESTAMP',
    });
  });

  it('R-EVT-03 a future-dated valuation is rejected', () => {
    expect(checkHygiene(withStreams({}), valuation(7_500, T0, T0 + 1), DEFAULT_CONFIG, T0)).toMatchObject({
      code: 'FUTURE_TIMESTAMP',
    });
  });

  it('R-EVT-04 trade aged exactly 2000 ms is fresh; 2001 ms is STALE (T1-08 vector: exec +5000 recv +7001)', () => {
    const s = withStreams({});
    const fresh = trade({ price: 80, at: T0 + 5_000, recvAt: T0 + 7_000 });
    const stale = trade({ price: 80, at: T0 + 5_000, recvAt: T0 + 7_001 });
    expect(checkHygiene(s, fresh, DEFAULT_CONFIG, T0 + 7_000)).toEqual({ ok: true });
    expect(checkHygiene(s, stale, DEFAULT_CONFIG, T0 + 7_001)).toMatchObject({
      code: 'STALE_EVENT',
      detail: { ageMs: 2_001, maxAgeMs: 2_000 },
    });
  });

  it('R-EVT-04 stale book (now − 2001) is rejected (T3-07 vector)', () => {
    const e = book({ at: T0, yes: [[70, 10]] });
    expect(checkHygiene(withStreams({}), e, DEFAULT_CONFIG, T0 + 2_001)).toMatchObject({ code: 'STALE_EVENT' });
  });

  it('R-EVT-05 replayed fillId is a FILL_DUPLICATE (code DUPLICATE_EVENT, A17)', () => {
    const s = withStreams({ appliedFillIds: ['f1'] });
    expect(checkHygiene(s, fill({ orderId: 'ord-1', qty: 2, at: T0, fillId: 'f1' }), DEFAULT_CONFIG, T0)).toEqual({
      ok: false,
      auditKind: 'FILL_DUPLICATE',
      code: 'DUPLICATE_EVENT',
      detail: { fillId: 'f1' },
    });
  });

  it('R-EVT-01 duplicate is reported before staleness (one code per rejection)', () => {
    const s = withStreams({ seenEventIds: ['x'] });
    const e = trade({ price: 80, at: T0, recvAt: T0 + 9_000, id: 'x' });
    expect(checkHygiene(s, e, DEFAULT_CONFIG, T0 + 9_000)).toMatchObject({ code: 'DUPLICATE_EVENT' });
  });

  const { cumulativeFilledQty: _omitted, ...terminalWithoutQty } = terminal('o', 0, T0);
  const malformed: Array<[string, EngineEvent]> = [
    ['float trade price', trade({ price: 79.5, at: T0 })],
    ['zero-qty fill', fill({ orderId: 'o', qty: 0, at: T0 })],
    ['TERMINAL without cumulativeFilledQty', terminalWithoutQty],
    ['book level off the price grid', book({ at: T0, yes: [[100, 1]] })],
    ['float valuation', valuation(7_500.5, T0)],
    ['float external flow', flow(0.5, T0)],
  ];

  it.each([op('PAUSE', T0), tick(T0), flow(-10_000, T0), unknown('o', T0)])(
    'accepts a well-formed $kind event with no market timestamp',
    (event) => {
      expect(checkHygiene(withStreams({}), event, DEFAULT_CONFIG, T0)).toEqual({ ok: true });
    },
  );

  it.each(malformed)('A14 malformed input (%s) is INVALID_EVENT', (_label, event) => {
    expect(checkHygiene(withStreams({}), event, DEFAULT_CONFIG, T0)).toMatchObject({ code: 'INVALID_EVENT' });
  });
});

describe('recording accepted events', () => {
  it('R-EVT-01/02 records the id and advances the per-ticker seq; input state is not mutated', () => {
    const s = withStreams({});
    const next = recordAccepted(s, trade({ price: 79, at: T0 + 1_000, seq: 7, id: 't7' }));
    expect(next.streams.seenEventIds).toEqual(['t7']);
    expect(next.streams.lastTradeSeq).toEqual({ A: 7 });
    expect(next.streams.lastBookSeq).toEqual({});
    expect(s.streams.seenEventIds).toEqual([]);

    const afterBook = recordAccepted(next, book({ at: T0 + 2_000, seq: 3, id: 'b3' }));
    expect(afterBook.streams.lastBookSeq).toEqual({ A: 3 });
    expect(afterBook.streams.lastTradeSeq).toEqual({ A: 7 });
  });

  it('R-EVT-05 fills are not recorded here (the ledger records appliedFillIds when it applies them)', () => {
    const s = withStreams({});
    expect(recordAccepted(s, fill({ orderId: 'o', qty: 1, at: T0 }))).toBe(s);
  });

  it('A16 seenEventIds is a bounded ring that drops the oldest id', () => {
    const ids = Array.from({ length: SEEN_EVENT_IDS_CAP }, (_, i) => `e${i}`);
    const next = recordAccepted(withStreams({ seenEventIds: ids }), op('PAUSE', T0));
    expect(next.streams.seenEventIds).toHaveLength(SEEN_EVENT_IDS_CAP);
    expect(next.streams.seenEventIds[0]).toBe('e1');
    expect(next.streams.seenEventIds.at(-1)).toBe(op('PAUSE', T0).id);
  });
});
