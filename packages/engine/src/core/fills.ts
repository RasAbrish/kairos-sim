import type { EngineState, FillEvent, Ms, OrderIntent, Position, RiskConfig } from '@kairos/contracts';
import { proceeds } from './book.ts';
import { afterSellClosed, afterSellFill } from './exit.ts';
import { findIntentByOrderId, remainingCents, utcDateOf, withIntent, withPosition, withReservation } from './ledger.ts';
import { initialSignal, startCooldown } from './signal.ts';
import { type AuditDraft, type Step, stepOf } from './step.ts';

export const invalid = (state: EngineState, reason: string, orderId: string): Step =>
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
  if (intent.side === 'SELL') {
    // R-EXT-07: a reconciled (partial / zero) exit waits ≥ 2000 ms for a retry; the latch is kept.
    const exit = afterSellClosed(s, intent, config, now);
    return stepOf(exit.state, [...audit, ...exit.audit]);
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
  // 06 §6.7 / A7: count and spend belong to the UTC day the fill EXECUTED. A fill executed before midnight
  // but received after the rollover debits C but leaves the new day's quota and spend untouched (Q3).
  const fillDay = utcDateOf(fill.executedAtMs);
  const today = fillDay === state.day.utcDate;
  const base = { ticker: intent.ticker, intentId: intent.intentId };
  const audit: AuditDraft[] = [
    {
      ...base,
      kind: 'FILL_APPLIED',
      code: 'BUY_FILL',
      detail: {
        orderId: fill.orderId,
        qty: fill.qty,
        priceCents: fill.priceCents,
        feeCents: fill.feeCents,
        ...(today ? {} : { attributedUtcDate: fillDay }),
      },
    },
  ];

  // R-LED-03: the verified cost+fee replaces that much of the reservation (C falls, R falls: free unchanged).
  let s = withReservation(state, intent.intentId, {
    ...r,
    consumedCents: Math.min(r.maxDebitCents, r.consumedCents + costCents),
    holdsEntrySlot: firstFill ? false : r.holdsEntrySlot,
  });
  // R-LED-02 / R-LED-04: a positive fill counts its order once; gross spend is never refunded.
  const day = today
    ? {
        ...s.day,
        grossBuySpendCents: s.day.grossBuySpendCents + costCents,
        filledBuysToday: s.day.filledBuysToday + (firstFill ? 1 : 0),
      }
    : s.day;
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

function applySellFill(
  state: EngineState,
  intent: OrderIntent,
  position: Position,
  fill: FillEvent,
  config: RiskConfig,
  now: Ms,
): Step {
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
  const closed = afterSellFill(s, intent.ticker, config, now);
  return stepOf(closed.state, [
    {
      ticker: intent.ticker,
      intentId: intent.intentId,
      kind: 'FILL_APPLIED',
      code: 'SELL_FILL',
      detail: { orderId: fill.orderId, qty: fill.qty, priceCents: fill.priceCents, feeCents: fill.feeCents },
    },
    ...closed.audit,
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
      : applySellFill(s, intent, position, fill, config, now);
  return closeIfComplete(step, intent.intentId, config, now);
}
