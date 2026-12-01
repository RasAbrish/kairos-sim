import type { BookEvent, EngineEvent, EngineState, Ms, PersistedBook, RiskConfig } from '@kairos/contracts';
import { planEntry } from './entry.ts';
import { isLatched, type OrderPlan, onFreshBook, onTickExits } from './exit.ts';
import { applyFill } from './fills.ts';
import { checkHygiene, recordAccepted } from './hygiene.ts';
import { applyExternalFlow } from './ledger.ts';
import { applyOutcome } from './outcomes.ts';
import { onTrade } from './signal.ts';
import { type AuditDraft, type Step, stepOf } from './step.ts';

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
 * One event through the pure pipeline (03 §3.3): hygiene → route by kind. Never throws for bad market
 * data (it is audited). The only async work, persisting and dispatching, is left to the shell.
 */
export function processEvent(state: EngineState, event: EngineEvent, config: RiskConfig, now: Ms): OrderPlan {
  const hygiene = checkHygiene(state, event, config, now);
  if (!hygiene.ok) {
    const ticker = event.kind === 'TRADE' || event.kind === 'BOOK' ? { ticker: event.ticker } : {};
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
      if (!sig.crossing) return noOrders(stepOf(withSignal, audit));
      // R-SIG-03: the crossing consumed the arm; admission decides (and the shell gates + persists).
      const plan = planEntry(withSignal, event, config, now);
      return { ...plan, audit: [...audit, ...plan.audit] };
    }
    case 'BOOK':
      // R-EXT-01..07: every fresh book re-evaluates the held position on that contract.
      return onFreshBook(storeBook(s, event), event.ticker, config, now);
    case 'FILL':
      return noOrders(applyFill(s, event, config, now));
    case 'ORDER_OUTCOME':
      return noOrders(applyOutcome(s, event, config, now));
    case 'EXTERNAL_FLOW':
      return noOrders(stepOf(applyExternalFlow(s, event.amountCents)));
    case 'TICK':
      // Cooldown / arm expiry are evaluated lazily; a tick can make an exit retry due (R-EXT-07).
      return onTickExits(s, config, now);
    case 'OPERATOR':
    case 'VALUATION':
      // P5: modes (PAUSE/STOP/RESUME) and loss evaluation. Accepted and recorded, no effect yet.
      return noOrders(stepOf(s));
  }
}
