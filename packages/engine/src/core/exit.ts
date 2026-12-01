import type {
  EngineState,
  Ms,
  OrderIntent,
  PersistedBook,
  PlaceOrderCommand,
  Position,
  RiskConfig,
  Ticker,
} from '@kairos/contracts';
import { bestYesBid, isBelowStop, isFresh, proceeds, sellLimitPrice } from './book.ts';
import { nextCommandId, nextIntentIds } from './ids.ts';
import { isOpenIntent, ledgerFor, withIntent, withPosition } from './ledger.ts';
import { permits } from './modes.ts';
import { initialSignal, startCooldown } from './signal.ts';
import { type AuditDraft, type Step, stepOf } from './step.ts';

/** A pure step that may also plan IOC orders; the shell persists the state before dispatching them. */
export interface OrderPlan extends Step {
  places: PlaceOrderCommand[];
}

/* Exit machine per position (05 §5.4). "Latched" = latchedAtMs !== null; every state after the trigger
 * (SELL_PENDING, RETRY_WAIT, BLOCKED_NO_BIDS, SELL_UNKNOWN) is a latched sub-state. */

export const isLatched = (p: Position): boolean => p.exit.latchedAtMs !== null;
const isLive = (p: Position | undefined): p is Position =>
  p !== undefined && p.ownedQty > 0 && p.exit.state !== 'CLOSED';
const stopText = (p: Position): string => `${p.stopRef.proceedsCents}/${p.stopRef.qty}`;
const withExit = (p: Position, exit: Partial<Position['exit']>): Position => ({ ...p, exit: { ...p.exit, ...exit } });

/** Quantity of open SELL intents not yet verified as filled. */
const inFlightSellQty = (state: EngineState, ticker: Ticker): number =>
  Object.values(state.intents)
    .filter((i) => i.side === 'SELL' && i.ticker === ticker && isOpenIntent(i))
    .reduce((sum, i) => sum + i.plannedQty - i.verifiedFilledQty, 0);

/** Try to place ONE IOC sell for a latched position against a FRESH book. */
function trySell(
  state: EngineState,
  p: Position,
  book: PersistedBook,
  config: RiskConfig,
  now: Ms,
  audit: AuditDraft[],
): OrderPlan {
  const at = { ticker: p.ticker };
  const done = (s: EngineState, extra: AuditDraft[]): OrderPlan => ({ ...stepOf(s, [...audit, ...extra]), places: [] });
  const s0 = withPosition(state, p);

  // R-EXT-05 / A15: one sell in flight per position; never oversell.
  if (p.exit.state === 'SELL_PENDING')
    return done(s0, [{ ...at, kind: 'BLOCK', code: 'EXIT_SELL_PENDING', detail: {} }]);
  // R-EXT-08: an UNKNOWN sell forbids any further sell until reconciled.
  if (p.exit.state === 'SELL_UNKNOWN')
    return done(s0, [
      { ...at, kind: 'BLOCK', code: 'EXIT_SELL_UNKNOWN', detail: { intentId: p.exit.activeSellIntentId } },
    ]);
  // R-EXT-07: after a reconciled partial exit, wait ≥ 2000 ms (and a fresh book) before retrying.
  const last = p.exit.lastSellTerminalAtMs;
  if (p.exit.state === 'RETRY_WAIT' && last !== null && now - last < config.exitRetryMinMs) {
    return done(s0, [
      {
        ...at,
        kind: 'EXIT',
        code: 'EXIT_RETRY_WAIT',
        detail: { ownedQty: p.ownedQty, retryAfterMs: last + config.exitRetryMinMs },
      },
    ]);
  }
  // R-MOD-03/04/05: the latch stays, but this mode may not sell.
  if (!permits(state.mode, 'SELL'))
    return done(s0, [{ ...at, kind: 'BLOCK', code: 'MODE_BLOCKS_SELL', detail: { mode: state.mode } }]);
  // R-EXT-06: no bids → nothing sold, no fake closure.
  const best = bestYesBid(book.yesBids);
  if (best === null) {
    return done(withPosition(state, withExit(p, { state: 'BLOCKED_NO_BIDS' })), [
      { ...at, kind: 'EXIT', code: 'EXIT_NO_BIDS', detail: { bookId: book.id } },
    ]);
  }
  // A15: qty = verified owned − in flight.
  const qty = p.ownedQty - inFlightSellQty(state, p.ticker);
  if (qty <= 0) return done(s0, [{ ...at, kind: 'EXIT', code: 'NOTHING_OWNED', detail: { ownedQty: p.ownedQty } }]);

  // R-EXT-05: limit from the FRESH best bid, max(1, bid − 2), never entry − 2.
  const limitPriceCents = sellLimitPrice(best, config.sellFloorOffsetCents);
  const ids = nextIntentIds(state);
  const cmd = nextCommandId(ids.state);
  const ledger = ledgerFor(state);
  const intent: OrderIntent = {
    intentId: ids.intentId,
    orderId: ids.orderId,
    side: 'SELL',
    ledger,
    ticker: p.ticker,
    gameId: p.gameId,
    plannedQty: qty,
    limitPriceCents,
    status: 'PENDING_SUBMIT',
    verifiedFilledQty: 0,
    reportedCumulativeFilledQty: null,
    fillIds: [],
    firstFillUtcDate: null,
    entryBookId: null,
    createdAtMs: now,
    terminalAtMs: null,
  };
  const place: PlaceOrderCommand = {
    type: 'PLACE_ORDER',
    commandId: cmd.commandId,
    intentId: ids.intentId,
    orderId: ids.orderId,
    ledger,
    ticker: p.ticker,
    gameId: p.gameId,
    side: 'SELL',
    tif: 'IOC',
    limitPriceCents,
    qty,
    issuedAtMs: now,
  };
  const s = withPosition(
    withIntent(cmd.state, intent),
    withExit(p, { state: 'SELL_PENDING', activeSellIntentId: ids.intentId }),
  );
  const dispatched: AuditDraft = {
    ...at,
    intentId: ids.intentId,
    kind: 'COMMAND',
    code: 'DISPATCHED',
    detail: { orderId: ids.orderId, side: 'SELL', qty, limitPriceCents, bestYesBid: best },
  };
  return { ...stepOf(s, [...audit, dispatched], [place]), places: [place] };
}

/** A fresh, accepted BOOK for `ticker`: evaluate the stop (if not latched) and act on the latch. */
export function onFreshBook(state: EngineState, ticker: Ticker, config: RiskConfig, now: Ms): OrderPlan {
  const p = state.positions[ticker];
  const bookId = state.latestBookIdByTicker[ticker];
  const book = bookId === undefined ? undefined : state.books[bookId];
  // R-EXT-03: only a fresh book is ever evaluated (stale books are rejected before this point).
  if (!isLive(p) || book === undefined || !isFresh(book.executedAtMs, now, config.maxBookAgeMs)) {
    return { ...stepOf(state), places: [] };
  }
  // R-EXT-01: B(q) through current fresh YES depth for verified owned q; unfillable q adds 0.
  const proceedsNow = proceeds(book.yesBids, p.ownedQty);
  const below = isBelowStop(proceedsNow, p.ownedQty, p.stopRef);
  const mark = { proceedsNow, qty: p.ownedQty, stopRef: stopText(p), bookId: book.id };

  if (!isLatched(p)) {
    // R-EXT-02: strict B(q) < B_entry; equality never exits.
    if (!below) {
      return {
        ...stepOf(state, [
          { ticker, kind: 'EXIT', code: 'STOP_NOT_TRIGGERED', detail: { ...mark, state: p.exit.state } },
        ]),
        places: [],
      };
    }
    // R-EXT-04: the exit latches now and never un-latches.
    const latched = withExit(p, { state: 'LATCHED', latchedAtMs: now });
    return trySell(state, latched, book, config, now, [{ ticker, kind: 'EXIT', code: 'STOP_TRIGGERED', detail: mark }]);
  }
  // R-EXT-04: a rebound does not clear the latch.
  const held: AuditDraft[] = below
    ? []
    : [{ ticker, kind: 'EXIT', code: 'EXIT_LATCH_HELD', detail: { ...mark, bestYesBid: bestYesBid(book.yesBids) } }];
  return trySell(state, p, book, config, now, held);
}

/** TICK: a position in RETRY_WAIT whose 2000 ms elapsed retries against the latest book if it is fresh. */
export function onTickExits(state: EngineState, config: RiskConfig, now: Ms): OrderPlan {
  let plan: OrderPlan = { ...stepOf(state), places: [] };
  for (const p of Object.values(state.positions)) {
    const last = p.exit.lastSellTerminalAtMs;
    if (p.exit.state !== 'RETRY_WAIT' || last === null || now - last < config.exitRetryMinMs) continue;
    const next = onFreshBook(plan.state, p.ticker, config, now);
    plan = {
      state: next.state,
      audit: [...plan.audit, ...next.audit],
      commands: [...plan.commands, ...next.commands],
      places: [...plan.places, ...next.places],
    };
  }
  return plan;
}

/** After a SELL fill: when nothing is owned any more the position is CLOSED and the ticker cools down. */
export function afterSellFill(state: EngineState, ticker: Ticker, config: RiskConfig, now: Ms): Step {
  const p = state.positions[ticker];
  if (p === undefined || p.ownedQty > 0 || p.exit.state === 'CLOSED') return stepOf(state);
  // R-SIG-07: a closed position starts the 60 s cooldown.
  const signal = startCooldown(state.signals[ticker] ?? initialSignal(ticker), now, config);
  const s = {
    ...withPosition(state, withExit(p, { state: 'CLOSED' })),
    signals: { ...state.signals, [ticker]: signal },
  };
  return stepOf(s, [
    { ticker, kind: 'EXIT', code: 'POSITION_CLOSED', detail: { soldQty: p.exit.soldQty } },
    { ticker, kind: 'SIGNAL', code: 'COOLDOWN_STARTED', detail: { cooldownUntilMs: signal.cooldownUntilMs } },
  ]);
}

/** A SELL intent is reconciled closed: anything still owned waits ≥ 2000 ms for a retry (R-EXT-07). */
export function afterSellClosed(state: EngineState, intent: OrderIntent, config: RiskConfig, now: Ms): Step {
  const p = state.positions[intent.ticker];
  if (p === undefined || p.exit.activeSellIntentId !== intent.intentId) return stepOf(state);
  if (p.exit.state === 'CLOSED') return stepOf(withPosition(state, withExit(p, { activeSellIntentId: null })));
  const retry = withExit(p, { state: 'RETRY_WAIT', activeSellIntentId: null, lastSellTerminalAtMs: now });
  return stepOf(withPosition(state, retry), [
    {
      ticker: p.ticker,
      kind: 'EXIT',
      code: 'EXIT_RETRY_WAIT',
      detail: { ownedQty: p.ownedQty, retryAfterMs: now + config.exitRetryMinMs },
    },
  ]);
}

/** R-EXT-08: the sell's venue status is unknown — block further sells on this position. */
export function markSellUnknown(state: EngineState, intent: OrderIntent): EngineState {
  const p = state.positions[intent.ticker];
  if (p === undefined || p.exit.activeSellIntentId !== intent.intentId) return state;
  return withPosition(state, withExit(p, { state: 'SELL_UNKNOWN' }));
}
