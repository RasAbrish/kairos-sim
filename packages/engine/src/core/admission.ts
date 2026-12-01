import type { Cents, EngineState, GameId, Ms, ReasonCode, RiskConfig, Ticker } from '@kairos/contracts';
import { isFresh } from './book.ts';
import {
  activeTickers,
  exposure,
  freeCashCents,
  intentsOn,
  isOpenIntent,
  isOpenPosition,
  pendingEntrySlots,
} from './ledger.ts';
import { dayLimits } from './limits.ts';
import { permits } from './modes.ts';
import { type SizingResult, sizeEntry } from './sizing.ts';

export type AdmissionDecision =
  | {
      ok: true;
      ticker: Ticker;
      gameId: GameId;
      qty: number;
      limitPriceCents: Cents;
      maxDebitCents: Cents;
      entryBookId: string;
      sizing: Extract<SizingResult, { ok: true }>;
    }
  | { ok: false; code: ReasonCode; detail: Record<string, string | number | boolean | null> };

const no = (code: ReasonCode, detail: Record<string, string | number | boolean | null> = {}): AdmissionDecision => ({
  ok: false,
  code,
  detail,
});

/** Why this contract cannot be entered regardless of market data, or null if it is free. */
export function contractBlock(
  state: EngineState,
  ticker: Ticker,
): 'UNKNOWN_ORDER_ON_CONTRACT' | 'ACTIVE_INTENT_OR_POSITION' | null {
  const onTicker = intentsOn(state, ticker);
  // R-SIG-08: an UNKNOWN order on this contract prohibits re-entry until reconciled.
  if (onTicker.some((i) => i.status === 'UNKNOWN')) return 'UNKNOWN_ORDER_ON_CONTRACT';
  // R-ENT-07: one active intent or position per contract.
  const position = state.positions[ticker];
  if (onTicker.some(isOpenIntent) || (position !== undefined && isOpenPosition(position))) {
    return 'ACTIVE_INTENT_OR_POSITION';
  }
  return null;
}

/**
 * Every entry guard, pure (R-ENT-06). Runs INSIDE the admission gate, so the capacity it reads cannot
 * change before the reservation is made. Returns the first failing guard's single reason code.
 */
export function checkAdmission(
  state: EngineState,
  ticker: Ticker,
  gameId: GameId,
  config: RiskConfig,
  now: Ms,
): AdmissionDecision {
  // R-MOD-07: the loss halt removes BUY in every mode. Checked first: it is the more specific reason
  // (a halt always leaves the engine in a non-buying mode, so the mode check would otherwise mask it).
  if (state.riskHalt.halted) return no('RISK_HALTED', { lossCents: state.riskHalt.lossCents, mode: state.mode });
  // R-MOD-01..05: only modes that permit BUY may enter.
  if (!permits(state.mode, 'BUY')) return no('MODE_BLOCKS_BUY', { mode: state.mode });
  // R-REC-03: after recovery, new entries need an explicit RESUME.
  if (state.recovery.resumeRequired) return no('RECOVERY_RESUME_REQUIRED');
  // 06 §6.7: no verified day baseline ⇒ no entries.
  if (state.day.status !== 'VERIFIED') return no('MISSING_DAY_BASELINE');

  const contract = contractBlock(state, ticker);
  if (contract !== null) return no(contract);

  // R-ENT-02: a fresh book is required.
  const bookId = state.latestBookIdByTicker[ticker];
  const book = bookId === undefined ? undefined : state.books[bookId];
  if (book === undefined) return no('BOOK_MISSING');
  if (!isFresh(book.executedAtMs, now, config.maxBookAgeMs)) {
    return no('BOOK_STALE', { bookId: book.id, ageMs: now - book.executedAtMs });
  }

  // R-ENT-06: filledBuysToday + pendingEntrySlots + 1 ≤ 100.
  const filled = state.day.filledBuysToday;
  const pending = pendingEntrySlots(state);
  if (filled + pending + 1 > config.maxFilledBuyOrdersPerDay) {
    return no('DAILY_BUY_QUOTA', { filledBuysToday: filled, pendingEntrySlots: pending });
  }
  // R-ENT-06: at most 20 contracts with an open intent or position.
  const slots = activeTickers(state).size;
  if (slots + 1 > config.maxContractSlots) return no('SLOT_CAP', { activeSlots: slots });

  // R-ENT-03 / R-ENT-07: budgets from the frozen day baseline and current ledger.
  const limits = dayLimits(state.day, config);
  const exp = exposure(state);
  const sizing = sizeEntry(
    book,
    {
      perBuyCents: limits.perBuyLimitCents,
      freeCashCents: freeCashCents(state),
      dailySpendRemainingCents: limits.dailyGrossBuyCapCents - state.day.grossBuySpendCents,
      totalExposureHeadroomCents: limits.totalExposureCapCents - exp.totalCents,
      gameExposureHeadroomCents: limits.perGameCapCents - (exp.byGame.get(gameId) ?? 0),
    },
    config,
  );
  if (!sizing.ok) return no(sizing.code, { ...sizing.detail, bookId: book.id });

  return {
    ok: true,
    ticker,
    gameId,
    qty: sizing.qty,
    limitPriceCents: config.buyLimitCapCents, // R-ENT-01: IOC buy capped at 80¢
    maxDebitCents: sizing.maxDebitCents,
    entryBookId: book.id, // R-ENT-05 / A5: the persisted pre-submission book
    sizing,
  };
}
