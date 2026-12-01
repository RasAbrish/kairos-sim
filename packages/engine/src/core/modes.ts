import type { CancelOrderCommand, EngineState, Mode, Ms, OrderIntent } from '@kairos/contracts';
import { nextCommandId } from './ids.ts';
import { isOpenIntent, ledgerFor } from './ledger.ts';
import { type AuditDraft, type Step, stepOf } from './step.ts';

/**
 * Mode permission matrix (03-architecture §3.4): the single source of truth for what each mode may emit.
 * `riskHalt` is an overlay applied by admission (it removes BUY in every mode), not a mode.
 */
export type ModeAction = 'BUY' | 'SELL' | 'CANCEL' | 'RECONCILE';

const MATRIX: Readonly<Record<Mode, Readonly<Record<ModeAction, boolean>>>> = {
  // R-MOD-01: guarded buys + verified exits + cancels
  LIVE: { BUY: true, SELL: true, CANCEL: true, RECONCILE: true },
  // R-MOD-02: no buys; cancels pending buys; continues approved exits
  EXIT_ONLY: { BUY: false, SELL: true, CANCEL: true, RECONCILE: true },
  // R-MOD-05: only cancel/reconcile of existing orders
  STOPPING: { BUY: false, SELL: false, CANCEL: true, RECONCILE: true },
  // R-MOD-03: no write commands at all (not even cancel); reconcile is a read
  OFF: { BUY: false, SELL: false, CANCEL: false, RECONCILE: true },
  // R-MOD-04: never emits PRODUCTION writes (demo-ledger trading is not implemented, A13)
  DEMO: { BUY: false, SELL: false, CANCEL: false, RECONCILE: true },
};

export const permits = (mode: Mode, action: ModeAction): boolean => MATRIX[mode][action];

/** Orders that may still be live at the venue (terminal-awaiting-fills is already done there). */
const isCancellable = (i: OrderIntent): boolean =>
  i.status === 'PENDING_SUBMIT' || i.status === 'SUBMITTED' || i.status === 'UNKNOWN';

export function changeMode(state: EngineState, to: Mode, by: string): Step {
  if (state.mode === to) return stepOf(state);
  return stepOf({ ...state, mode: to }, [{ kind: 'MODE', code: 'MODE_CHANGED', detail: { from: state.mode, to, by } }]);
}

/**
 * Cancel open orders, only if the CURRENT mode permits CANCEL (OFF / DEMO never do, R-MOD-03/04).
 * A cancel is a request: the intent and its reservation stay until the venue's outcome arrives (R-LED-03).
 */
export function cancelOpenOrders(
  state: EngineState,
  which: 'PENDING_BUYS' | 'ALL',
  reason: CancelOrderCommand['reason'],
  now: Ms,
): Step {
  if (!permits(state.mode, 'CANCEL')) return stepOf(state);
  let s = state;
  const audit: AuditDraft[] = [];
  const commands: CancelOrderCommand[] = [];
  for (const intent of Object.values(state.intents)) {
    if (!isCancellable(intent) || (which === 'PENDING_BUYS' && intent.side !== 'BUY')) continue;
    const cmd = nextCommandId(s);
    s = cmd.state;
    commands.push({
      type: 'CANCEL_ORDER',
      commandId: cmd.commandId,
      orderId: intent.orderId,
      ledger: ledgerFor(state),
      reason,
      issuedAtMs: now,
    });
    audit.push({
      kind: 'COMMAND',
      code: 'DISPATCHED',
      ticker: intent.ticker,
      intentId: intent.intentId,
      detail: { type: 'CANCEL_ORDER', orderId: intent.orderId, side: intent.side, reason },
    });
  }
  return stepOf(s, audit, commands);
}

/** A10: STOPPING ends (→ OFF) once no order is open any more. */
export function settleStopping(state: EngineState): Step {
  if (state.mode !== 'STOPPING' || Object.values(state.intents).some(isOpenIntent)) return stepOf(state);
  return changeMode(state, 'OFF', 'STOPPING complete: no open orders');
}
