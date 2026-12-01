import type {
  EngineState,
  FillEvent,
  Ms,
  OrderIntent,
  OrderOutcomeEvent,
  Position,
  RiskConfig,
} from '@kairos/contracts';
import { proceeds } from './book.ts';
import { nextCommandId } from './ids.ts';
import { findIntentByOrderId, remainingCents, utcDateOf, withIntent, withPosition, withReservation } from './ledger.ts';
import { initialSignal, startCooldown } from './signal.ts';
import { type AuditDraft, type Step, stepOf } from './step.ts';

const invalid = (state: EngineState, reason: string, orderId: string): Step =>
  stepOf(state, [{ kind: 'EVENT_REJECTED', code: 'INVALID_EVENT', detail: { reason, orderId } }]);

/**
 * Close an intent: release whatever allowance is still reserved, free its entry slot, and (zero-fill BUY)
 * start the ticker's cooldown. R-LED-03: only allowance confirmed unused is released.
 */
export function closeIntent(
  state: EngineState,
  intent: OrderIntent,
  config: RiskConfig,
  now: Ms,
  auditZeroRelease: boolean,
): Step {
  const audit: AuditDraft[] = [];
  const r = state.ledger.reservations[intent.intentId];
  let s = withIntent(withReservation(state, intent.intentId, null), { ...intent, status: 'CLOSED' });
  const base = { ticker: intent.ticker, intentId: intent.intentId };
  if (r !== undefined) {
    const releasedCents = remainingCents(r);
    if (releasedCents > 0 || auditZeroRelease) {
      audit.push({
        ...base,
        kind: 'RELEASE',
        code: 'RESERVATION_RELEASED',
        detail: { orderId: intent.orderId, releasedCents },
      });
    }
    if (r.holdsEntrySlot)
      audit.push({ ...base, kind: 'RELEASE', code: 'SLOT_RELEASED', detail: { orderId: intent.orderId } });
  }
  if (intent.side === 'BUY' && intent.verifiedFilledQty === 0) {
    // R-SIG-06 / R-SIG-07: a confirmed unsuccessful attempt cannot revive; cooldown 60 s.
    const signal = startCooldown(state.signals[intent.ticker] ?? initialSignal(intent.ticker), now, config);
    s = { ...s, signals: { ...s.signals, [intent.ticker]: signal } };
    audit.push({
      ...base,
      kind: 'SIGNAL',
      code: 'COOLDOWN_STARTED',
      detail: { cooldownUntilMs: signal.cooldownUntilMs },
    });
  }
  return stepOf(s, audit);
}

/** After a fill: if the venue already reported TERMINAL and every reported fill is now verified, close. */
function closeIfComplete(step: Step, intentId: string, config: RiskConfig, now: Ms): Step {
  const intent = step.state.intents[intentId];
  if (intent?.status !== 'TERMINAL_AWAITING_FILLS' || intent.verifiedFilledQty !== intent.reportedCumulativeFilledQty) {
    return step;
  }
  const closed = closeIntent(step.state, intent, config, now, false);
  return stepOf(closed.state, [...step.audit, ...closed.audit]);
}

function applyBuyFill(state: EngineState, intent: OrderIntent, fill: FillEvent): Step {
  const r = state.ledger.reservations[intent.intentId];
  const entryBook = intent.entryBookId === null ? undefined : state.books[intent.entryBookId];
  if (r === undefined || entryBook === undefined)
    throw new Error(`invariant: open BUY ${intent.intentId} lost its reservation or entry book`);

  const costCents = fill.qty * fill.priceCents + fill.feeCents;
  const firstFill = intent.verifiedFilledQty === 0;
  const base = { ticker: intent.ticker, intentId: intent.intentId };
  const audit: AuditDraft[] = [
    {
      ...base,
      kind: 'FILL_APPLIED',
      code: 'BUY_FILL',
      detail: { orderId: fill.orderId, qty: fill.qty, priceCents: fill.priceCents, feeCents: fill.feeCents },
    },
  ];

  // R-LED-03: the verified cost+fee replaces that much of the reservation (C falls, R falls: free unchanged).
  let s = withReservation(state, intent.intentId, {
    ...r,
    consumedCents: Math.min(r.maxDebitCents, r.consumedCents + costCents),
    holdsEntrySlot: firstFill ? false : r.holdsEntrySlot,
  });
  // R-LED-02 / R-LED-04: a positive fill counts its order once; gross spend is never refunded.
  const day = {
    ...s.day,
    grossBuySpendCents: s.day.grossBuySpendCents + costCents,
    filledBuysToday: s.day.filledBuysToday + (firstFill ? 1 : 0),
  };
  s = { ...s, day, ledger: { ...s.ledger, cashCents: s.ledger.cashCents - costCents } };
  if (firstFill)
    audit.push({
      ...base,
      kind: 'RESERVATION',
      code: 'SLOT_CONVERTED',
      detail: { filledBuysToday: day.filledBuysToday },
    });

  // R-ENT-08: partial fills become a position; never topped up. R-ENT-05: B_entry from the ENTRY book
  // for the ACTUAL filled quantity.
  const prev = s.positions[intent.ticker];
  const p = prev?.entryBookId === intent.entryBookId ? prev : undefined;
  const entryQty = (p?.entryQty ?? 0) + fill.qty;
  const position: Position = {
    ticker: intent.ticker,
    gameId: intent.gameId,
    ownedQty: (p?.ownedQty ?? 0) + fill.qty,
    entryQty,
    entryCostCents: (p?.entryCostCents ?? 0) + fill.qty * fill.priceCents,
    entryFeesCents: (p?.entryFeesCents ?? 0) + fill.feeCents,
    stopRef: { proceedsCents: proceeds(entryBook.yesBids, entryQty), qty: entryQty },
    entryBookId: entryBook.id,
    exit: p?.exit ?? {
      state: 'WATCHING',
      latchedAtMs: null,
      activeSellIntentId: null,
      lastSellTerminalAtMs: null,
      soldQty: 0,
    },
    openedAtMs: p?.openedAtMs ?? fill.executedAtMs,
  };
  s = withPosition(s, position);
  // A7: the order is attributed to the UTC day of its first fill's execution time.
  const firstFillUtcDate = firstFill ? utcDateOf(fill.executedAtMs) : intent.firstFillUtcDate;
  s = withIntent(s, {
    ...intent,
    verifiedFilledQty: intent.verifiedFilledQty + fill.qty,
    fillIds: [...intent.fillIds, fill.fillId],
    firstFillUtcDate,
  });
  return stepOf(s, audit);
}

function applySellFill(state: EngineState, intent: OrderIntent, position: Position, fill: FillEvent): Step {
  const netCents = fill.qty * fill.priceCents - fill.feeCents;
  let s: EngineState = { ...state, ledger: { ...state.ledger, cashCents: state.ledger.cashCents + netCents } };
  s = withPosition(s, {
    ...position,
    ownedQty: position.ownedQty - fill.qty,
    exit: { ...position.exit, soldQty: position.exit.soldQty + fill.qty },
  });
  s = withIntent(s, {
    ...intent,
    verifiedFilledQty: intent.verifiedFilledQty + fill.qty,
    fillIds: [...intent.fillIds, fill.fillId],
  });
  return stepOf(s, [
    {
      ticker: intent.ticker,
      intentId: intent.intentId,
      kind: 'FILL_APPLIED',
      code: 'SELL_FILL',
      detail: { orderId: fill.orderId, qty: fill.qty, priceCents: fill.priceCents, feeCents: fill.feeCents },
    },
  ]);
}

/** Apply a (hygiene-accepted, non-duplicate) fill. Malformed or contradictory fills are never applied (A14). */
export function applyFill(state: EngineState, fill: FillEvent, config: RiskConfig, now: Ms): Step {
  const intent = findIntentByOrderId(state, fill.orderId);
  if (intent === undefined) return invalid(state, 'unknown orderId', fill.orderId);
  if (intent.side !== fill.side) return invalid(state, 'side mismatch', fill.orderId);
  const cap = intent.reportedCumulativeFilledQty ?? intent.plannedQty;
  if (intent.verifiedFilledQty + fill.qty > cap) return invalid(state, 'over-fill', fill.orderId);
  const beyondLimit =
    fill.side === 'BUY' ? fill.priceCents > intent.limitPriceCents : fill.priceCents < intent.limitPriceCents;
  if (beyondLimit) return invalid(state, 'price beyond IOC limit', fill.orderId);
  const position = state.positions[intent.ticker];
  if (fill.side === 'SELL' && (position === undefined || fill.qty > position.ownedQty)) {
    return invalid(state, 'sell exceeds owned quantity', fill.orderId);
  }

  // R-EVT-05: remember the fillId so a replay is a no-op.
  const s: EngineState = {
    ...state,
    streams: { ...state.streams, appliedFillIds: [...state.streams.appliedFillIds, fill.fillId] },
  };
  const step =
    fill.side === 'BUY' || position === undefined
      ? applyBuyFill(s, intent, fill)
      : applySellFill(s, intent, position, fill);
  return closeIfComplete(step, intent.intentId, config, now);
}

/** ORDER_OUTCOME reconciliation (05 §5.3). R-LED-01: an ack alone never moves anything. */
export function applyOutcome(state: EngineState, o: OrderOutcomeEvent, config: RiskConfig, now: Ms): Step {
  const intent = findIntentByOrderId(state, o.orderId);
  if (intent === undefined) return invalid(state, 'unknown orderId', o.orderId);
  if (intent.status === 'CLOSED') return invalid(state, 'intent already closed', o.orderId);
  const base = { ticker: intent.ticker, intentId: intent.intentId };

  if (o.status === 'UNKNOWN') {
    // R-SIG-08 / R-EXT-08: keep reservation, slot and exposure; block the contract; ask (read-only).
    const ids = nextCommandId(withIntent(state, { ...intent, status: 'UNKNOWN' }));
    const code = intent.side === 'BUY' ? 'UNKNOWN_ORDER_ON_CONTRACT' : 'EXIT_SELL_UNKNOWN';
    return stepOf(
      ids.state,
      [
        { ...base, kind: 'BLOCK', code, detail: { orderId: o.orderId } },
        { ...base, kind: 'COMMAND', code: 'RECONCILE_REQUESTED', detail: { orderId: o.orderId, write: false } },
      ],
      [{ type: 'RECONCILE_ORDER', commandId: ids.commandId, orderId: o.orderId, issuedAtMs: now }],
    );
  }

  const cumulative = o.cumulativeFilledQty ?? 0;
  if (cumulative < intent.verifiedFilledQty || cumulative > intent.plannedQty) {
    return invalid(state, 'cumulativeFilledQty contradicts verified/planned qty', o.orderId);
  }
  const reported: OrderIntent = { ...intent, reportedCumulativeFilledQty: cumulative, terminalAtMs: now };
  if (cumulative === intent.verifiedFilledQty) return closeIntent(state, reported, config, now, true);

  // R-LED-03: fills executed but not yet received keep their allowance; release only (planned − cumulative).
  let s = withIntent(state, { ...reported, status: 'TERMINAL_AWAITING_FILLS' });
  const r = s.ledger.reservations[intent.intentId];
  if (r === undefined) return stepOf(s);
  const unusedAllowance = (intent.plannedQty - cumulative) * (intent.limitPriceCents + config.feeCentsPerContract);
  const maxDebitCents = Math.max(r.consumedCents, r.maxDebitCents - unusedAllowance);
  const releasedCents = r.maxDebitCents - maxDebitCents;
  s = withReservation(s, intent.intentId, { ...r, maxDebitCents });
  return stepOf(s, [
    {
      ...base,
      kind: 'RELEASE',
      code: 'RESERVATION_RELEASED',
      detail: { orderId: o.orderId, releasedCents, awaitingFillQty: cumulative - intent.verifiedFilledQty },
    },
  ]);
}
