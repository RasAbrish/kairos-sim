import type { EngineState, Ms, RiskConfig } from '@kairos/contracts';
import { utcDateOf } from './ledger.ts';

/**
 * Cold start with no seed and nothing on disk: the SAFEST state (05 §5.5). Mode OFF (no writes at all) and the
 * day baseline marked MISSING (A18), so nothing can be bought until an operator-provided seed/baseline exists.
 */
export function coldStartState(config: RiskConfig, now: Ms): EngineState {
  return {
    schemaVersion: 1,
    mode: 'OFF',
    riskHalt: { halted: false, atMs: null, lossCents: null },
    recovery: { resumeRequired: false, reason: null },
    day: {
      utcDate: utcDateOf(now),
      status: 'MISSING',
      openingCashD: config.openingCashDCents,
      openingEquityE0: config.openingEquityE0Cents,
      filledBuysToday: 0,
      grossBuySpendCents: 0,
    },
    ledger: { cashCents: config.openingCashDCents, externalNetFlowsCents: 0, valuation: null, reservations: {} },
    intents: {},
    positions: {},
    signals: {},
    books: {},
    latestBookIdByTicker: {},
    streams: { lastTradeSeq: {}, lastBookSeq: {}, seenEventIds: [], appliedFillIds: [] },
    counters: { intent: 0, command: 0, audit: 0 },
  };
}
