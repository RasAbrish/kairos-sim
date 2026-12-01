import type {
  EngineState,
  Ms,
  PlaceOrderCommand,
  ReasonCode,
  RiskConfig,
  SubmitAck,
  Ticker,
  TradeEvent,
} from '@kairos/contracts';
import { checkAdmission } from './admission.ts';
import { markSellUnknown, type OrderPlan } from './exit.ts';
import { closeIntent } from './fills.ts';
import { nextCommandId, nextIntentIds } from './ids.ts';
import { ledgerFor, withIntent, withReservation } from './ledger.ts';
import { initialSignal, startCooldown } from './signal.ts';
import { type Step, stepOf } from './step.ts';

/** Entry planning returns the shared OrderPlan shape: at most one IOC BUY, dispatched after the write-ahead save. */
export type EntryPlan = OrderPlan;

/** A consumed crossing that fails any guard: one reason code, then a 60 s cooldown (R-SIG-06/07). */
export function skipEntry(
  state: EngineState,
  ticker: Ticker,
  code: ReasonCode,
  detail: Record<string, string | number | boolean | null>,
  config: RiskConfig,
  now: Ms,
): Step {
  const signal = startCooldown(state.signals[ticker] ?? initialSignal(ticker), now, config);
  return stepOf({ ...state, signals: { ...state.signals, [ticker]: signal } }, [
    { kind: 'SKIP', code, ticker, detail: { ...detail, cooldownUntilMs: signal.cooldownUntilMs } },
    { kind: 'SIGNAL', code: 'COOLDOWN_STARTED', ticker, detail: { cooldownUntilMs: signal.cooldownUntilMs } },
  ]);
}

/**
 * Crossing → admission (R-ENT-01, R-ENT-06). Pure: checks every guard against `state` and, if all pass,
 * reserves (intent PENDING_SUBMIT + reservation + slot) and plans one IOC BUY. The shell must persist the
 * returned state BEFORE dispatching `place`, and must run this inside the admission gate.
 */
export function planEntry(state: EngineState, trade: TradeEvent, config: RiskConfig, now: Ms): EntryPlan {
  const d = checkAdmission(state, trade.ticker, trade.gameId, config, now);
  if (!d.ok) return { ...skipEntry(state, trade.ticker, d.code, d.detail, config, now), places: [] };

  const ids = nextIntentIds(state);
  const cmd = nextCommandId(ids.state);
  const ledger = ledgerFor(state);
  let s = withIntent(cmd.state, {
    intentId: ids.intentId,
    orderId: ids.orderId,
    side: 'BUY',
    ledger,
    ticker: d.ticker,
    gameId: d.gameId,
    plannedQty: d.qty,
    limitPriceCents: d.limitPriceCents,
    status: 'PENDING_SUBMIT',
    verifiedFilledQty: 0,
    reportedCumulativeFilledQty: null,
    fillIds: [],
    firstFillUtcDate: null,
    entryBookId: d.entryBookId,
    createdAtMs: now,
    terminalAtMs: null,
  });
  s = withReservation(s, ids.intentId, {
    intentId: ids.intentId,
    ticker: d.ticker,
    gameId: d.gameId,
    maxDebitCents: d.maxDebitCents,
    consumedCents: 0,
    holdsEntrySlot: true,
    createdAtMs: now,
  });
  const place: PlaceOrderCommand = {
    type: 'PLACE_ORDER',
    commandId: cmd.commandId,
    intentId: ids.intentId,
    orderId: ids.orderId,
    ledger,
    ticker: d.ticker,
    gameId: d.gameId,
    side: 'BUY',
    tif: 'IOC',
    limitPriceCents: d.limitPriceCents,
    qty: d.qty,
    issuedAtMs: now,
  };
  const base = { ticker: d.ticker, intentId: ids.intentId };
  return {
    state: s,
    commands: [place],
    places: [place],
    audit: [
      {
        ...base,
        kind: 'RESERVATION',
        code: 'ADMITTED',
        detail: {
          qty: d.qty,
          maxDebitCents: d.maxDebitCents,
          askCents: d.sizing.bestAskCents,
          sellDepth: d.sizing.sellDepth,
          bookId: d.entryBookId,
        },
      },
      {
        ...base,
        kind: 'COMMAND',
        code: 'DISPATCHED',
        detail: { orderId: ids.orderId, side: 'BUY', qty: d.qty, limitPriceCents: d.limitPriceCents },
      },
    ],
  };
}

/**
 * Result of dispatching a PLACE_ORDER. R-LED-01: an ack is never a fill.
 *  - accepted   → SUBMITTED (await fills/outcome)
 *  - rejected   → confirmed non-use: close, release, cooldown (R-SIG-06)
 *  - error      → we cannot know whether the venue got it: UNKNOWN + read-only reconcile (safer)
 */
export function applySubmitResult(
  state: EngineState,
  place: PlaceOrderCommand,
  result: SubmitAck | 'ERROR',
  config: RiskConfig,
  now: Ms,
): Step {
  const intent = state.intents[place.intentId];
  if (intent === undefined || intent.status !== 'PENDING_SUBMIT') return stepOf(state);
  const base = { ticker: intent.ticker, intentId: intent.intentId };

  if (result === 'ERROR') {
    const unknownState = withIntent(state, { ...intent, status: 'UNKNOWN' });
    // R-EXT-08: an unknown SELL also blocks further sells on the position.
    const cmd = nextCommandId(intent.side === 'SELL' ? markSellUnknown(unknownState, intent) : unknownState);
    const blockCode = intent.side === 'BUY' ? 'UNKNOWN_ORDER_ON_CONTRACT' : 'EXIT_SELL_UNKNOWN';
    return stepOf(
      cmd.state,
      [
        { ...base, kind: 'BLOCK', code: blockCode, detail: { orderId: intent.orderId, cause: 'submit failed' } },
        { ...base, kind: 'COMMAND', code: 'RECONCILE_REQUESTED', detail: { orderId: intent.orderId, write: false } },
      ],
      [{ type: 'RECONCILE_ORDER', commandId: cmd.commandId, orderId: intent.orderId, issuedAtMs: now }],
    );
  }

  const ackAudit = {
    ...base,
    kind: 'ACK' as const,
    code: 'ACKED' as const,
    detail: { orderId: intent.orderId, accepted: result.accepted },
  };
  if (result.accepted) return stepOf(withIntent(state, { ...intent, status: 'SUBMITTED' }), [ackAudit]);

  const closed = closeIntent(
    state,
    { ...intent, reportedCumulativeFilledQty: 0, terminalAtMs: now },
    config,
    now,
    true,
  );
  return stepOf(closed.state, [ackAudit, ...closed.audit]);
}
