import type { BookEvent, EngineEvent, EngineState, Ms, PersistedBook, RiskConfig } from '@kairos/contracts';
import { type EntryPlan, planEntry } from './entry.ts';
import { applyFill, applyOutcome } from './fills.ts';
import { checkHygiene, recordAccepted } from './hygiene.ts';
import { applyExternalFlow } from './ledger.ts';
import { onTrade } from './signal.ts';
import { stepOf } from './step.ts';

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

/**
 * One event through the pure pipeline (03 §3.3): hygiene → route by kind. Never throws for bad market
 * data (it is audited). The only async work, persisting and dispatching, is left to the shell.
 */
export function processEvent(state: EngineState, event: EngineEvent, config: RiskConfig, now: Ms): EntryPlan {
  const hygiene = checkHygiene(state, event, config, now);
  if (!hygiene.ok) {
    const ticker = event.kind === 'TRADE' || event.kind === 'BOOK' ? { ticker: event.ticker } : {};
    const eventId = event.kind === 'FILL' ? {} : { eventId: event.id };
    return {
      ...stepOf(state, [
        { kind: hygiene.auditKind, code: hygiene.code, ...ticker, ...eventId, detail: hygiene.detail },
      ]),
      place: null,
    };
  }
  const s = recordAccepted(state, event);

  switch (event.kind) {
    case 'TRADE': {
      const sig = onTrade(s.signals[event.ticker], event, config, now);
      const withSignal = { ...s, signals: { ...s.signals, [event.ticker]: sig.signal } };
      const audit =
        sig.audit === null ? [] : [{ kind: 'SIGNAL' as const, ticker: event.ticker, eventId: event.id, ...sig.audit }];
      if (!sig.crossing) return { ...stepOf(withSignal, audit), place: null };
      // R-SIG-03: the crossing consumed the arm; admission decides (and the shell gates + persists).
      const plan = planEntry(withSignal, event, config, now);
      return { ...plan, audit: [...audit, ...plan.audit] };
    }
    case 'BOOK':
      return { ...stepOf(storeBook(s, event)), place: null };
    case 'FILL':
      return { ...applyFill(s, event, config, now), place: null };
    case 'ORDER_OUTCOME':
      return { ...applyOutcome(s, event, config, now), place: null };
    case 'EXTERNAL_FLOW':
      return { ...stepOf(applyExternalFlow(s, event.amountCents)), place: null };
    case 'TICK':
      // Timers are evaluated lazily against `now` (cooldown expiry, arm expiry); a tick only advances time.
      return { ...stepOf(s), place: null };
    case 'OPERATOR':
    case 'VALUATION':
      // P5: modes (PAUSE/STOP/RESUME) and loss evaluation. Accepted and recorded, no effect yet.
      return { ...stepOf(s), place: null };
  }
}
