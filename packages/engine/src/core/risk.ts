import type { Cents, EngineState, Ms, RiskConfig } from '@kairos/contracts';
import { isFresh } from './book.ts';
import { dayLimits } from './limits.ts';
import { cancelOpenOrders, changeMode } from './modes.ts';
import { andThen, type Step, stepOf } from './step.ts';

/**
 * R-LED-07: daily loss = max(0, E0 + F − C − L). Null when there is no valuation L at all:
 * a missing L is never assumed to be 0 (that would invent a loss) nor full value (that would hide one).
 */
export function dailyLossCents(state: EngineState): Cents | null {
  const v = state.ledger.valuation;
  if (v === null) return null;
  const { openingEquityE0 } = state.day;
  const { externalNetFlowsCents: F, cashCents: C } = state.ledger;
  return Math.max(0, openingEquityE0 + F - C - v.netLiquidationCents);
}

/**
 * Loss-halt evaluation (05 §5.7), run after VALUATION, FILL and EXTERNAL_FLOW.
 *  - A9: only a FRESH valuation (now − asOf ≤ 2000 ms) is evaluated; a stale one is audited, never used.
 *  - Halt when loss ≥ 5 % of E0 (equality triggers). The halt is persisted and sticky: nothing here clears it.
 *  - LIVE → EXIT_ONLY and pending buys are cancelled; other modes gain nothing; untriggered positions are
 *    never auto-sold (exits stay governed by their own latch).
 *  `audited`: emit LOSS_EVALUATED even without a change (true for VALUATION events).
 */
export function evaluateRisk(state: EngineState, config: RiskConfig, now: Ms, audited: boolean): Step {
  const v = state.ledger.valuation;
  if (v === null) return stepOf(state);
  if (!isFresh(v.asOfMs, now, config.maxBookAgeMs)) {
    const detail = { evaluated: false, reason: 'stale valuation', asOfMs: v.asOfMs, ageMs: now - v.asOfMs };
    return stepOf(state, audited ? [{ kind: 'HALT', code: 'LOSS_EVALUATED', detail }] : []);
  }
  const loss = dailyLossCents(state) ?? 0;
  const threshold = dayLimits(state.day, config).lossHaltThresholdCents;
  const evaluated = stepOf(state, [
    {
      kind: 'HALT',
      code: 'LOSS_EVALUATED',
      detail: { L: v.netLiquidationCents, dailyLossCents: loss, haltThresholdCents: threshold },
    },
  ]);
  const base = audited || loss >= threshold ? evaluated : stepOf(state);
  if (loss < threshold || state.riskHalt.halted) return base;

  // R-MOD-07: trigger the sticky halt.
  const halted = andThen(base, (s) =>
    stepOf({ ...s, riskHalt: { halted: true, atMs: now, lossCents: loss } }, [
      {
        kind: 'HALT',
        code: 'HALT_TRIGGERED',
        detail: { lossCents: loss, haltThresholdCents: threshold, mode: s.mode },
      },
    ]),
  );
  if (state.mode !== 'LIVE') return halted; // OFF / DEMO / STOPPING / EXIT_ONLY: mode unchanged
  return andThen(
    andThen(halted, (s) => changeMode(s, 'EXIT_ONLY', 'RISK HALT')),
    (s) => cancelOpenOrders(s, 'PENDING_BUYS', 'EXIT_ONLY_CANCEL_PENDING_BUY', now),
  );
}
