import type { EngineState, Ms, OrderIntent, OrderOutcomeEvent, RiskConfig } from '@kairos/contracts';
import { markSellUnknown } from './exit.ts';
import { closeIntent, invalid } from './fills.ts';
import { nextCommandId } from './ids.ts';
import { findIntentByOrderId, withIntent, withReservation } from './ledger.ts';
import { type Step, stepOf } from './step.ts';

/** ORDER_OUTCOME reconciliation (05 §5.3). R-LED-01: an ack alone never moves anything. */
export function applyOutcome(state: EngineState, o: OrderOutcomeEvent, config: RiskConfig, now: Ms): Step {
  const intent = findIntentByOrderId(state, o.orderId);
  if (intent === undefined) return invalid(state, 'unknown orderId', o.orderId);
  if (intent.status === 'CLOSED') return invalid(state, 'intent already closed', o.orderId);
  const base = { ticker: intent.ticker, intentId: intent.intentId };

  if (o.status === 'UNKNOWN') {
    // R-SIG-08 / R-EXT-08: keep reservation, slot and exposure; block the contract; ask (read-only).
    const unknownState = withIntent(state, { ...intent, status: 'UNKNOWN' });
    const ids = nextCommandId(intent.side === 'SELL' ? markSellUnknown(unknownState, intent) : unknownState);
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
