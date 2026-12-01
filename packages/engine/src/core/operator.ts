import type { EngineState, Ms, OperatorActionEvent } from '@kairos/contracts';
import { cancelOpenOrders, changeMode, settleStopping } from './modes.ts';
import { andThen, type Step, stepOf } from './step.ts';

const unchanged = (state: EngineState, action: string): Step =>
  stepOf(state, [{ kind: 'MODE', code: 'MODE_UNCHANGED', detail: { mode: state.mode, action } }]);

/** Operator actions (05 §5.5). Every action is audited, including the ones that change nothing. */
export function applyOperator(state: EngineState, event: OperatorActionEvent, now: Ms): Step {
  switch (event.action) {
    case 'PAUSE':
      return applyPause(state, now);
    case 'STOP':
      return applyStop(state, now);
    case 'RESUME':
      return applyResume(state);
  }
}

/**
 * R-MOD-06: PAUSE turns LIVE into EXIT_ONLY and cancels pending buys (R-MOD-02); exits continue.
 * Idempotent in EXIT_ONLY; OFF, STOPPING and DEMO are unchanged (PAUSE never grants a permission).
 */
function applyPause(state: EngineState, now: Ms): Step {
  if (state.mode !== 'LIVE') return unchanged(state, 'PAUSE');
  return andThen(changeMode(state, 'EXIT_ONLY', 'OPERATOR PAUSE'), (s) =>
    cancelOpenOrders(s, 'PENDING_BUYS', 'EXIT_ONLY_CANCEL_PENDING_BUY', now),
  );
}

/**
 * A10 / R-MOD-05: STOP moves LIVE / EXIT_ONLY to STOPPING and cancels ALL existing orders (§3.4 "all existing").
 * STOPPING becomes OFF once nothing is open. STOP is a no-op in OFF, DEMO and STOPPING.
 */
function applyStop(state: EngineState, now: Ms): Step {
  if (state.mode !== 'LIVE' && state.mode !== 'EXIT_ONLY') return unchanged(state, 'STOP');
  const stopping = andThen(changeMode(state, 'STOPPING', 'OPERATOR STOP'), (s) =>
    cancelOpenOrders(s, 'ALL', 'STOPPING_CANCEL', now),
  );
  return andThen(stopping, settleStopping);
}

/**
 * A11 / R-REC-03: RESUME clears the recovery gate. EXIT_ONLY returns to LIVE only when NOT risk-halted;
 * the halt itself is sticky and can never be cleared by RESUME (R-MOD-07). Other modes are unchanged.
 */
function applyResume(state: EngineState): Step {
  const recoveryCleared = state.recovery.resumeRequired;
  const s: EngineState = { ...state, recovery: { resumeRequired: false, reason: null } };
  if (state.mode === 'EXIT_ONLY' && state.riskHalt.halted) {
    return stepOf(s, [
      {
        kind: 'MODE',
        code: 'RESUME_REJECTED',
        detail: { mode: s.mode, reason: 'risk halt is sticky', recoveryCleared },
      },
    ]);
  }
  if (state.mode === 'EXIT_ONLY') {
    return stepOf({ ...s, mode: 'LIVE' }, [
      {
        kind: 'MODE',
        code: 'MODE_CHANGED',
        detail: { from: 'EXIT_ONLY', to: 'LIVE', by: 'OPERATOR RESUME', recoveryCleared },
      },
    ]);
  }
  return stepOf(s, [{ kind: 'MODE', code: 'RESUME_ACCEPTED', detail: { mode: s.mode, recoveryCleared } }]);
}
