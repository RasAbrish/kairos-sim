import type { EngineState, Ms, OperatorActionEvent } from '@kairos/contracts';
import { type Step, stepOf } from './step.ts';

/**
 * Operator actions. P4 implements RESUME (needed to leave the recovery gate); PAUSE and STOP land in P5
 * together with the rest of the mode machine.
 */
export function applyOperator(state: EngineState, event: OperatorActionEvent, _now: Ms): Step {
  if (event.action !== 'RESUME') return stepOf(state); // P5
  return applyResume(state);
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
