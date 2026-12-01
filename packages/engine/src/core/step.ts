import type { AuditEntry, Command, EngineState, Ms } from '@kairos/contracts';

/** Audit entry before the shell stamps `seq` and `atMs`. */
export type AuditDraft = Omit<AuditEntry, 'seq' | 'atMs'>;

/** Result of a pure core transition: `(state, input, config, now) → Step`. */
export interface Step {
  state: EngineState;
  commands: Command[];
  audit: AuditDraft[];
}

export const stepOf = (state: EngineState, audit: AuditDraft[] = [], commands: Command[] = []): Step => ({
  state,
  commands,
  audit,
});

/** Run `next` on the state produced by `first`, concatenating audit and commands in order. */
export function andThen(first: Step, next: (state: EngineState) => Step): Step {
  const second = next(first.state);
  return stepOf(second.state, [...first.audit, ...second.audit], [...first.commands, ...second.commands]);
}

/** Assign deterministic, gap-free audit sequence numbers from the persisted counter. */
export function stampAudit(
  state: EngineState,
  drafts: ReadonlyArray<AuditDraft>,
  now: Ms,
): { state: EngineState; entries: AuditEntry[] } {
  let seq = state.counters.audit;
  const entries = drafts.map((d) => {
    seq += 1;
    return { seq, atMs: now, ...d };
  });
  return { state: { ...state, counters: { ...state.counters, audit: seq } }, entries };
}
