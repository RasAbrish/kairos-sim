import type { DayBaseline, EngineState, Ms, RiskConfig } from '@kairos/contracts';
import { isFresh } from './book.ts';
import { reservedCents, utcDateOf } from './ledger.ts';
import { type Step, stepOf } from './step.ts';

/*
 * UTC-midnight rollover (06 §6.7, Note B). Pure. Runs before every event, so the first event received on a
 * new UTC day (a TICK is enough) closes the old day and opens the new one. Nothing in flight is touched:
 * reservations, intents, positions, latches, signals and the sticky risk halt carry over unchanged.
 */

/** Why a new day's baseline cannot be verified, or null when it can (A32). */
function unverifiedReason(state: EngineState, config: RiskConfig, now: Ms): string | null {
  const v = state.ledger.valuation;
  if (v === null) return 'no valuation L';
  if (!isFresh(v.asOfMs, now, config.maxBookAgeMs)) return 'stale valuation L';
  const unknown = Object.values(state.intents).filter((i) => i.status === 'UNKNOWN').length;
  if (unknown > 0) return `${unknown} UNKNOWN order(s)`;
  return null;
}

/**
 * R-ENT-09 / R-LED-07: on a new UTC day, freeze the new D = C (reservations never debit C) and E0 = C + L,
 * reset the day's counters and F. A missing / stale L or an UNKNOWN order makes the baseline MISSING, which
 * blocks entries (MISSING_DAY_BASELINE) for that whole day; exits continue (A32).
 */
export function rolloverIfNewDay(state: EngineState, config: RiskConfig, now: Ms): Step {
  const today = utcDateOf(now);
  if (today <= state.day.utcDate) return stepOf(state);

  const closed = state.day;
  const C = state.ledger.cashCents;
  const L = state.ledger.valuation?.netLiquidationCents ?? null;
  const reason = unverifiedReason(state, config, now);
  const day: DayBaseline = {
    utcDate: today,
    status: reason === null ? 'VERIFIED' : 'MISSING',
    openingCashD: C,
    // A32: a MISSING day keeps a best-effort E0 (C + last L) only so loss and caps stay defined; entries are
    // blocked all day regardless.
    openingEquityE0: C + (L ?? 0),
    filledBuysToday: 0,
    grossBuySpendCents: 0,
  };
  const next: EngineState = { ...state, day, ledger: { ...state.ledger, externalNetFlowsCents: 0 } };
  return stepOf(next, [
    {
      kind: 'RECOVERY',
      code: 'DAY_ROLLOVER',
      detail: {
        closedUtcDate: closed.utcDate,
        closedFilledBuys: closed.filledBuysToday,
        closedGrossBuySpendCents: closed.grossBuySpendCents,
        utcDate: today,
        status: day.status,
        reason,
        openingCashD: day.openingCashD,
        openingEquityE0: day.openingEquityE0,
        carriedReservedCents: reservedCents(next),
        riskHalted: next.riskHalt.halted,
      },
    },
  ]);
}
