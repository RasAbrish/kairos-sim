import type {
  BookEvent,
  EngineState,
  ExternalFlowEvent,
  FillEvent,
  OperatorActionEvent,
  OrderOutcomeEvent,
  PriceLevel,
  Side,
  TickEvent,
  TradeEvent,
  ValuationEvent,
} from '@kairos/contracts';

/** 2026-01-01T12:00:00Z. All AC times are T0 + n ms. */
export const T0 = 1_767_268_800_000;

/*
 * Stateless event builders (08-test-plan). Defaults: ticker 'A', game 'G1', received == executed (fresh),
 * seq = executedAtMs, which strictly increases per ticker as long as the fixture is chronological.
 * Pass `seq` explicitly to build replays / out-of-order events.
 */

export function trade(o: {
  price: number;
  at: number;
  recvAt?: number;
  ticker?: string;
  gameId?: string;
  seq?: number;
  id?: string;
}): TradeEvent {
  const ticker = o.ticker ?? 'A';
  return {
    kind: 'TRADE',
    id: o.id ?? `tr-${ticker}-${o.at - T0}`,
    ticker,
    gameId: o.gameId ?? 'G1',
    seq: o.seq ?? o.at,
    executedAtMs: o.at,
    receivedAtMs: o.recvAt ?? o.at,
    priceCents: o.price,
  };
}

/** Standard book BK(t): YES 79×10, NO 20×10 ⇒ YES ask 80¢ × 10. */
export function book(o: {
  at: number;
  recvAt?: number;
  yes?: PriceLevel[];
  no?: PriceLevel[];
  ticker?: string;
  gameId?: string;
  seq?: number;
  id?: string;
}): BookEvent {
  const ticker = o.ticker ?? 'A';
  return {
    kind: 'BOOK',
    id: o.id ?? `bk-${ticker}-${o.at - T0}`,
    ticker,
    gameId: o.gameId ?? 'G1',
    seq: o.seq ?? o.at,
    executedAtMs: o.at,
    receivedAtMs: o.recvAt ?? o.at,
    yesBids: o.yes ?? [[79, 10]],
    noBids: o.no ?? [[20, 10]],
  };
}

export function fill(o: {
  orderId: string;
  qty: number;
  at: number;
  price?: number;
  fee?: number;
  side?: Side;
  recvAt?: number;
  fillId?: string;
}): FillEvent {
  return {
    kind: 'FILL',
    fillId: o.fillId ?? `${o.orderId}-f-${o.at - T0}`,
    orderId: o.orderId,
    side: o.side ?? 'BUY',
    qty: o.qty,
    priceCents: o.price ?? 80,
    feeCents: o.fee ?? o.qty,
    executedAtMs: o.at,
    receivedAtMs: o.recvAt ?? o.at,
  };
}

export const terminal = (orderId: string, cumulative: number, at: number): OrderOutcomeEvent => ({
  kind: 'ORDER_OUTCOME',
  id: `oo-${orderId}-${at - T0}`,
  orderId,
  status: 'TERMINAL',
  cumulativeFilledQty: cumulative,
  receivedAtMs: at,
});

export const unknown = (orderId: string, at: number): OrderOutcomeEvent => ({
  kind: 'ORDER_OUTCOME',
  id: `oo-${orderId}-${at - T0}`,
  orderId,
  status: 'UNKNOWN',
  receivedAtMs: at,
});

export const op = (action: OperatorActionEvent['action'], at: number): OperatorActionEvent => ({
  kind: 'OPERATOR',
  id: `op-${action}-${at - T0}`,
  action,
  receivedAtMs: at,
});

export const valuation = (L: number, at: number, asOf = at): ValuationEvent => ({
  kind: 'VALUATION',
  id: `val-${at - T0}`,
  netLiquidationCents: L,
  asOfMs: asOf,
  receivedAtMs: at,
});

export const flow = (amount: number, at: number): ExternalFlowEvent => ({
  kind: 'EXTERNAL_FLOW',
  id: `flow-${at - T0}`,
  amountCents: amount,
  receivedAtMs: at,
});

export const tick = (at: number): TickEvent => ({ kind: 'TICK', id: `tick-${at - T0}`, receivedAtMs: at });

/** Valid default durable state: LIVE, D = E0 = C = 50 000¢, F = 0, nothing open. */
export function emptyState(): EngineState {
  return {
    schemaVersion: 1,
    mode: 'LIVE',
    riskHalt: { halted: false, atMs: null, lossCents: null },
    recovery: { resumeRequired: false, reason: null },
    day: {
      utcDate: '2026-01-01',
      status: 'VERIFIED',
      openingCashD: 50_000,
      openingEquityE0: 50_000,
      filledBuysToday: 0,
      grossBuySpendCents: 0,
    },
    ledger: { cashCents: 50_000, externalNetFlowsCents: 0, valuation: null, reservations: {} },
    intents: {},
    positions: {},
    signals: {},
    books: {},
    latestBookIdByTicker: {},
    streams: { lastTradeSeq: {}, lastBookSeq: {}, seenEventIds: [], appliedFillIds: [] },
    counters: { intent: 0, command: 0, audit: 0 },
  };
}

/** Recursively freeze a value so any accidental mutation inside pure core code throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
