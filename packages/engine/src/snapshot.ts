import type {
  AuditEntry,
  Command,
  EngineState,
  EntryBlockReason,
  Ms,
  RiskConfig,
  Snapshot,
  Ticker,
} from '@kairos/contracts';
import { isFresh, proceeds } from './core/book.ts';
import {
  activeTickers,
  exposure,
  freeCashCents,
  intentsOn,
  isOpenIntent,
  isOpenPosition,
  pendingEntrySlots,
  remainingCents,
  reservedCents,
} from './core/ledger.ts';
import { dayLimits } from './core/limits.ts';
import { permits } from './core/modes.ts';
import { reasonMessage } from './core/reasons.ts';
import { dailyLossCents } from './core/risk.ts';

/** Display-only average price; engine logic never uses it (it compares rationals). */
const perContract = (proceedsCents: number, qty: number): number =>
  qty > 0 ? Math.round((proceedsCents / qty) * 100) / 100 : 0;

/** Why a new BUY would be refused right now: global reasons first, then per-ticker ones (sorted). */
function entryBlockReasons(state: EngineState, config: RiskConfig, now: Ms): EntryBlockReason[] {
  const out: EntryBlockReason[] = [];
  const global = (code: EntryBlockReason['code'], ctx: Record<string, string | number | null>) =>
    out.push({ scope: 'GLOBAL', code, message: reasonMessage(code, ctx) });
  const limits = dayLimits(state.day, config);
  if (state.riskHalt.halted) {
    global('RISK_HALTED', { lossCents: state.riskHalt.lossCents, thresholdCents: limits.lossHaltThresholdCents });
  }
  if (!permits(state.mode, 'BUY')) global('MODE_BLOCKS_BUY', { mode: state.mode });
  if (state.recovery.resumeRequired) global('RECOVERY_RESUME_REQUIRED', { reason: state.recovery.reason });
  if (state.day.status !== 'VERIFIED') global('MISSING_DAY_BASELINE', {});
  const pending = pendingEntrySlots(state);
  if (state.day.filledBuysToday + pending >= config.maxFilledBuyOrdersPerDay) {
    global('DAILY_BUY_QUOTA', { filled: state.day.filledBuysToday, pending, max: config.maxFilledBuyOrdersPerDay });
  }
  if (activeTickers(state).size >= config.maxContractSlots) global('SLOT_CAP', { max: config.maxContractSlots });

  const tickers = new Set<Ticker>([...Object.keys(state.signals), ...Object.keys(state.positions)]);
  for (const i of Object.values(state.intents)) tickers.add(i.ticker);
  for (const ticker of [...tickers].sort()) {
    const unknown = intentsOn(state, ticker).find((i) => i.status === 'UNKNOWN');
    const position = state.positions[ticker];
    const signal = state.signals[ticker];
    const add = (code: EntryBlockReason['code'], ctx: Record<string, string | number | null>) =>
      out.push({ scope: 'TICKER', ticker, code, message: reasonMessage(code, ctx) });
    if (unknown !== undefined) add('UNKNOWN_ORDER_ON_CONTRACT', { side: unknown.side, orderId: unknown.orderId });
    else if (intentsOn(state, ticker).some(isOpenIntent) || (position !== undefined && isOpenPosition(position))) {
      add('ACTIVE_INTENT_OR_POSITION', {});
    } else if (signal?.phase === 'COOLDOWN' && signal.cooldownUntilMs !== null && now < signal.cooldownUntilMs) {
      add('COOLDOWN_ACTIVE', { until: signal.cooldownUntilMs });
    }
  }
  return out;
}

/**
 * EngineState → UI Snapshot (types.ts §7, R-DEL-02). Pure and deterministic: `generatedAtMs` is the
 * injected clock's time (the last replayed event), never wall time.
 */
export function buildSnapshot(
  state: EngineState,
  trace: { commands: readonly Command[]; audit: readonly AuditEntry[] },
  config: RiskConfig,
  meta: { fixture: string; engineVersion: string; generatedAtMs: Ms },
): Snapshot {
  const limits = dayLimits(state.day, config);
  const exp = exposure(state);
  const now = meta.generatedAtMs;
  return {
    schemaVersion: 1,
    generatedAtMs: now,
    source: { fixture: meta.fixture, engineVersion: meta.engineVersion },
    mode: state.mode,
    riskHalt: { ...state.riskHalt, thresholdCents: limits.lossHaltThresholdCents },
    recovery: state.recovery,
    entryBlockReasons: entryBlockReasons(state, config, now),
    cash: {
      cashCents: state.ledger.cashCents,
      reservedCents: reservedCents(state),
      freeCents: freeCashCents(state),
      openingCashDCents: state.day.openingCashD,
      perBuyLimitCents: limits.perBuyLimitCents,
      grossBuySpendTodayCents: state.day.grossBuySpendCents,
      dailyGrossBuyCapCents: limits.dailyGrossBuyCapCents,
    },
    quota: { filledBuysToday: state.day.filledBuysToday, pendingEntrySlots: pendingEntrySlots(state), max: 100 },
    exposure: {
      totalCents: exp.totalCents,
      totalCapCents: limits.totalExposureCapCents,
      byGame: [...exp.byGame.entries()]
        .filter(([, cents]) => cents > 0)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([gameId, cents]) => ({ gameId, cents, capCents: limits.perGameCapCents })),
      activeSlots: activeTickers(state).size,
      maxSlots: 20,
    },
    loss: {
      E0: state.day.openingEquityE0,
      F: state.ledger.externalNetFlowsCents,
      C: state.ledger.cashCents,
      L: state.ledger.valuation?.netLiquidationCents ?? null,
      dailyLossCents: dailyLossCents(state),
      haltThresholdCents: limits.lossHaltThresholdCents,
    },
    positions: Object.values(state.positions)
      .filter(isOpenPosition)
      .sort((a, b) => a.ticker.localeCompare(b.ticker))
      .map((p) => {
        const bookId = state.latestBookIdByTicker[p.ticker];
        const book = bookId === undefined ? undefined : state.books[bookId];
        const markProceeds = book === undefined ? 0 : proceeds(book.yesBids, p.ownedQty);
        return {
          ticker: p.ticker,
          gameId: p.gameId,
          heldQty: p.ownedQty,
          entryQty: p.entryQty,
          stopRef: { ...p.stopRef, perContractCents: perContract(p.stopRef.proceedsCents, p.stopRef.qty) },
          lastMark:
            book === undefined
              ? null
              : {
                  proceedsCents: markProceeds,
                  qty: p.ownedQty,
                  perContractCents: perContract(markProceeds, p.ownedQty),
                  bookId: book.id,
                  fresh: isFresh(book.executedAtMs, now, config.maxBookAgeMs),
                },
          exitState: p.exit.state,
          soldQty: p.exit.soldQty,
        };
      }),
    openIntents: Object.values(state.intents)
      .filter(isOpenIntent)
      .map((i) => {
        const r = state.ledger.reservations[i.intentId];
        return {
          intentId: i.intentId,
          orderId: i.orderId,
          side: i.side,
          ticker: i.ticker,
          status: i.status,
          plannedQty: i.plannedQty,
          verifiedFilledQty: i.verifiedFilledQty,
          reservedRemainingCents: r === undefined ? 0 : remainingCents(r),
        };
      }),
    commands: [...trace.commands],
    audit: [...trace.audit],
  };
}
