import type { BookEvent, EngineEvent, EngineState, Ms, PersistedBook, RiskConfig } from '@kairos/contracts';
import { contractBlock } from './admission.ts';
import { rolloverIfNewDay } from './day.ts';
import { planEntry } from './entry.ts';
import { isLatched, type OrderPlan, onFreshBook, onTickExits } from './exit.ts';
import { applyFill } from './fills.ts';
import { checkHygiene, recordAccepted } from './hygiene.ts';
import { applyExternalFlow, findIntentByOrderId } from './ledger.ts';
import { settleStopping } from './modes.ts';
import { applyOperator } from './operator.ts';
import { applyOutcome } from './outcomes.ts';
import { evaluateRisk } from './risk.ts';
import { onTrade } from './signal.ts';
import { type AuditDraft, andThen, type Step, stepOf } from './step.ts';

/** Is this book still needed after a newer one arrives? (entry reference books are kept forever: R-ENT-05) */
function isReferenced(state: EngineState, bookId: string): boolean {
  return (
    Object.values(state.intents).some((i) => i.entryBookId === bookId) ||
    Object.values(state.positions).some((p) => p.entryBookId === bookId)
  );
}

/** Store the latest book per ticker; drop the previous latest unless it is an entry reference book. */
export function storeBook(state: EngineState, event: BookEvent): EngineState {
  const book: PersistedBook = {
    id: event.id,
    ticker: event.ticker,
    executedAtMs: event.executedAtMs,
    yesBids: event.yesBids,
    noBids: event.noBids,
  };
  const books = { ...state.books, [book.id]: book };
  const previousId = state.latestBookIdByTicker[event.ticker];
  if (previousId !== undefined && previousId !== book.id && !isReferenced(state, previousId)) delete books[previousId];
  return { ...state, books, latestBookIdByTicker: { ...state.latestBookIdByTicker, [event.ticker]: book.id } };
}

const noOrders = (step: Step): OrderPlan => ({ ...step, places: [] });

/** R-EXT-03: a stale book on a held contract is never evaluated and never a zero mark; say so in the trace. */
function staleBookNote(state: EngineState, event: EngineEvent): AuditDraft[] {
  if (event.kind !== 'BOOK') return [];
  const p = state.positions[event.ticker];
  if (p === undefined || p.ownedQty <= 0 || p.exit.state === 'CLOSED') return [];
  return [
    {
      kind: 'EXIT',
      code: 'EXIT_BOOK_STALE',
      ticker: event.ticker,
      eventId: event.id,
      detail: { bookId: event.id, exitState: p.exit.state, latched: isLatched(p) },
    },
  ];
}

/**
 * One event through the pure pipeline (03 §3.3): day rollover → hygiene → route by kind. Never throws for
 * bad market data (it is audited). The only async work, persisting and dispatching, is left to the shell.
 */
export function processEvent(state: EngineState, event: EngineEvent, config: RiskConfig, now: Ms): OrderPlan {
  // 06 §6.7: time decides the day, not the event, so the rollover also happens before a rejected event.
  const rolled = rolloverIfNewDay(state, config, now);
  const plan = processOnDay(rolled.state, event, config, now);
  return { ...plan, audit: [...rolled.audit, ...plan.audit] };
}

/** The event on the current day's state (after any rollover). */
function processOnDay(state: EngineState, event: EngineEvent, config: RiskConfig, now: Ms): OrderPlan {
  const hygiene = checkHygiene(state, event, config, now);
  if (!hygiene.ok) {
    const tickerOf =
      event.kind === 'TRADE' || event.kind === 'BOOK'
        ? event.ticker
        : event.kind === 'FILL' || event.kind === 'ORDER_OUTCOME'
          ? findIntentByOrderId(state, event.orderId)?.ticker
          : undefined;
    const ticker = tickerOf === undefined ? {} : { ticker: tickerOf };
    const eventId = event.kind === 'FILL' ? {} : { eventId: event.id };
    const rejected: AuditDraft = {
      kind: hygiene.auditKind,
      code: hygiene.code,
      ...ticker,
      ...eventId,
      detail: hygiene.detail,
    };
    const stale = hygiene.code === 'STALE_EVENT' ? staleBookNote(state, event) : [];
    return noOrders(stepOf(state, [rejected, ...stale]));
  }
  const s = recordAccepted(state, event);

  switch (event.kind) {
    case 'TRADE': {
      const sig = onTrade(s.signals[event.ticker], event, config, now);
      const withSignal = { ...s, signals: { ...s.signals, [event.ticker]: sig.signal } };
      const audit: AuditDraft[] =
        sig.audit === null ? [] : [{ kind: 'SIGNAL', ticker: event.ticker, eventId: event.id, ...sig.audit }];
      // 05 §5.1: while an intent/position exists on the contract, its high trades report the contract-level
      // reason (UNKNOWN order first, R-SIG-08) instead of the generic SIGNAL_CONSUMED. No order either way.
      const owned = sig.audit?.code === 'SIGNAL_CONSUMED' ? contractBlock(withSignal, event.ticker) : null;
      if (owned !== null && sig.audit !== null) {
        return noOrders(
          stepOf(withSignal, [
            { kind: 'BLOCK', ticker: event.ticker, eventId: event.id, code: owned, detail: sig.audit.detail },
          ]),
        );
      }
      if (!sig.crossing) return noOrders(stepOf(withSignal, audit));
      // R-SIG-03: the crossing consumed the arm; admission decides (and the shell gates + persists).
      const plan = planEntry(withSignal, event, config, now);
      return { ...plan, audit: [...audit, ...plan.audit] };
    }
    case 'BOOK':
      // R-EXT-01..07: every fresh book re-evaluates the held position on that contract.
      return onFreshBook(storeBook(s, event), event.ticker, config, now);
    case 'FILL': {
      // 05 §5.7: a fill changes C, so the loss is re-evaluated (against a fresh L only); a closed last
      // order may complete STOPPING.
      const filled = andThen(applyFill(s, event, config, now), (x) => evaluateRisk(x, config, now, false));
      return noOrders(andThen(filled, settleStopping));
    }
    case 'ORDER_OUTCOME':
      return noOrders(andThen(applyOutcome(s, event, config, now), settleStopping));
    case 'EXTERNAL_FLOW':
      // R-ENT-09 / R-LED-07: C and F move together (never D); an allocation cannot hide a loss.
      return noOrders(evaluateRisk(applyExternalFlow(s, event.amountCents), config, now, false));
    case 'VALUATION': {
      // R-LED-07: fixture-supplied conservative L; always audited.
      const valuation = { netLiquidationCents: event.netLiquidationCents, asOfMs: event.asOfMs };
      return noOrders(evaluateRisk({ ...s, ledger: { ...s.ledger, valuation } }, config, now, true));
    }
    case 'OPERATOR':
      // R-MOD-06 / A10 / A11: PAUSE, STOP, RESUME.
      return noOrders(applyOperator(s, event, now));
    case 'TICK': {
      // Cooldown / arm expiry are evaluated lazily; a tick can make an exit retry due (R-EXT-07)
      // and can complete STOPPING → OFF.
      const exits = onTickExits(s, config, now);
      return { ...andThen(exits, settleStopping), places: exits.places };
    }
  }
}
