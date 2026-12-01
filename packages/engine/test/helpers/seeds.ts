import type {
  DayBaseline,
  EngineState,
  Mode,
  OrderIntent,
  PersistedBook,
  Position,
  Reservation,
} from '@kairos/contracts';
import { emptyState, T0 } from './builders.ts';

/*
 * Seed builders: each test builds its own state (no shared mutable fixtures). Seeded intents/orders use
 * `seed-` ids so they can never collide with engine-generated `int-000001` / `ord-000001`.
 */

export function seedState(
  o: {
    mode?: Mode;
    day?: Partial<DayBaseline>;
    cashCents?: number;
    externalNetFlowsCents?: number;
    positions?: Position[];
    intents?: OrderIntent[];
    reservations?: Reservation[];
    books?: PersistedBook[];
  } = {},
): EngineState {
  const s = emptyState();
  const books = Object.fromEntries((o.books ?? []).map((b) => [b.id, b]));
  return {
    ...s,
    mode: o.mode ?? s.mode,
    day: { ...s.day, ...o.day },
    ledger: {
      ...s.ledger,
      cashCents: o.cashCents ?? s.ledger.cashCents,
      externalNetFlowsCents: o.externalNetFlowsCents ?? s.ledger.externalNetFlowsCents,
      reservations: Object.fromEntries((o.reservations ?? []).map((r) => [r.intentId, r])),
    },
    intents: Object.fromEntries((o.intents ?? []).map((i) => [i.intentId, i])),
    positions: Object.fromEntries((o.positions ?? []).map((p) => [p.ticker, p])),
    books,
  };
}

/** A persisted reference book (entry book of a seeded position or intent). */
export const refBook = (id: string, ticker: string, yes: PersistedBook['yesBids'] = [[79, 10]]): PersistedBook => ({
  id,
  ticker,
  executedAtMs: T0,
  yesBids: yes,
  noBids: [[20, 10]],
});

/** A held position (exit WATCHING). Exposure = cost + fees while owned == entryQty. */
export function seedPosition(o: {
  ticker: string;
  gameId?: string;
  owned: number;
  entryQty?: number;
  costCents: number;
  feesCents: number;
  stopRef?: { proceedsCents: number; qty: number };
  entryBookId?: string;
}): Position {
  const entryQty = o.entryQty ?? o.owned;
  return {
    ticker: o.ticker,
    gameId: o.gameId ?? 'G1',
    ownedQty: o.owned,
    entryQty,
    entryCostCents: o.costCents,
    entryFeesCents: o.feesCents,
    stopRef: o.stopRef ?? { proceedsCents: 79 * entryQty, qty: entryQty },
    entryBookId: o.entryBookId ?? `seed-bk-${o.ticker}`,
    exit: { state: 'WATCHING', latchedAtMs: null, activeSellIntentId: null, lastSellTerminalAtMs: null, soldQty: 0 },
    openedAtMs: T0,
  };
}

/** An open (SUBMITTED) BUY intent with its reservation and held entry slot. */
export function seedOpenBuy(o: {
  ticker: string;
  gameId?: string;
  plannedQty: number;
  status?: OrderIntent['status'];
}): { intent: OrderIntent; reservation: Reservation; book: PersistedBook } {
  const gameId = o.gameId ?? 'G1';
  const intentId = `seed-int-${o.ticker}`;
  const book = refBook(`seed-bk-${o.ticker}`, o.ticker);
  return {
    book,
    intent: {
      intentId,
      orderId: `seed-ord-${o.ticker}`,
      side: 'BUY',
      ledger: 'PRODUCTION',
      ticker: o.ticker,
      gameId,
      plannedQty: o.plannedQty,
      limitPriceCents: 80,
      status: o.status ?? 'SUBMITTED',
      verifiedFilledQty: 0,
      reportedCumulativeFilledQty: null,
      fillIds: [],
      firstFillUtcDate: null,
      entryBookId: book.id,
      createdAtMs: T0,
      terminalAtMs: null,
    },
    reservation: {
      intentId,
      ticker: o.ticker,
      gameId,
      maxDebitCents: o.plannedQty * 81,
      consumedCents: 0,
      holdsEntrySlot: true,
      createdAtMs: T0,
    },
  };
}

/** An in-flight (SUBMITTED) IOC SELL intent on a held position. */
export function seedOpenSell(o: {
  ticker: string;
  gameId?: string;
  qty: number;
  limitPriceCents: number;
}): OrderIntent {
  return {
    intentId: `seed-sell-${o.ticker}`,
    orderId: `seed-sord-${o.ticker}`,
    side: 'SELL',
    ledger: 'PRODUCTION',
    ticker: o.ticker,
    gameId: o.gameId ?? 'G1',
    plannedQty: o.qty,
    limitPriceCents: o.limitPriceCents,
    status: 'SUBMITTED',
    verifiedFilledQty: 0,
    reportedCumulativeFilledQty: null,
    fillIds: [],
    firstFillUtcDate: null,
    entryBookId: null,
    createdAtMs: T0,
    terminalAtMs: null,
  };
}
