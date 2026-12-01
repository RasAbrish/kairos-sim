import type {
  AuditEntry,
  Clock,
  Command,
  EngineEvent,
  EngineState,
  ExchangeAdapter,
  HandleResult,
  Ms,
  RiskConfig,
  StateStore,
  SubmitAck,
} from '@kairos/contracts';
import { applySubmitResult } from '../core/entry.ts';
import { coldStartState } from '../core/initial-state.ts';
import { permits } from '../core/modes.ts';
import { processEvent } from '../core/process.ts';
import { restoreAfterRestart } from '../core/recovery.ts';
import { type Step, stampAudit } from '../core/step.ts';
import { AdmissionGate, type Gate } from './admission-gate.ts';

export const ENGINE_VERSION = '0.1.0';

export interface EngineDeps {
  config: RiskConfig;
  clock: Clock;
  adapter: ExchangeAdapter;
  store: StateStore;
  initialState?: EngineState;
  /** Test seam (T4-02 only). Defaults to the real serial AdmissionGate. */
  gate?: Gate;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/**
 * Imperative shell: owns state, the gate, the store, the adapter and the clock. The only place that awaits.
 *
 * Per event, inside the gate:
 *   1. processEvent (pure)   → next state + audit (+ maybe a planned IOC order)
 *   2. store.save(next)       → write-ahead: persisted BEFORE it becomes the in-memory truth and before
 *                               any order is dispatched (a failed save changes nothing and sends nothing)
 *   3. commit + dispatch      → submit / cancel / reconcile; the submit result is a second pure step
 */
export class Engine {
  private state: EngineState;
  private readonly gate: Gate;
  private readonly auditLog: AuditEntry[] = [];
  private readonly commandLog: Command[] = [];

  private constructor(
    private readonly deps: EngineDeps,
    state: EngineState,
  ) {
    this.state = structuredClone(state);
    this.gate = deps.gate ?? new AdmissionGate();
  }

  static async create(deps: EngineDeps): Promise<Engine> {
    const engine = new Engine(deps, deps.initialState ?? coldStartState(deps.config, deps.clock.now()));
    await deps.store.save(engine.state);
    return engine;
  }

  /**
   * Restart from the store (R-REC-01/02/03): validate, run the restore pass (open orders → UNKNOWN,
   * resumeRequired), persist it, then send ONLY read-only RECONCILE_ORDER commands. Never resubmits.
   * Throws if there is nothing to restore or the file is invalid (fail closed).
   */
  static async load(deps: Omit<EngineDeps, 'initialState'>): Promise<Engine> {
    const loaded = await deps.store.load();
    if (loaded === null) throw new Error('Engine.load: no saved state to restore');
    const engine = new Engine(deps, loaded);
    const now = deps.clock.now();
    await engine.gate.runExclusive(() =>
      engine.commit(restoreAfterRestart(engine.state, now), now, { commands: [], audit: [] }),
    );
    return engine;
  }

  /** Safe to call concurrently: events are processed one at a time through the admission gate. */
  handle(event: EngineEvent): Promise<HandleResult> {
    return this.gate.runExclusive(() => this.process(event));
  }

  /** Deep-frozen copy of the current state (callers can never mutate engine state). */
  getState(): Readonly<EngineState> {
    return deepFreeze(structuredClone(this.state));
  }

  async save(): Promise<void> {
    await this.gate.runExclusive(() => this.deps.store.save(this.state));
  }

  /** Full audit and command trace since this engine instance started. */
  trace(): { audit: readonly AuditEntry[]; commands: readonly Command[] } {
    return { audit: this.auditLog, commands: this.commandLog };
  }

  private async process(event: EngineEvent): Promise<HandleResult> {
    const { config, adapter } = this.deps;
    const now = this.deps.clock.now();
    const out: HandleResult = { commands: [], audit: [] };

    const plan = processEvent(this.state, event, config, now);
    await this.commit(plan, now, out);

    // Orders were persisted as PENDING_SUBMIT by the commit above; only now are they sent.
    for (const place of plan.places) {
      this.assertWritePermitted(place);
      let result: SubmitAck | 'ERROR';
      try {
        result = await adapter.submit(place);
      } catch {
        result = 'ERROR'; // we cannot know whether the venue received it → UNKNOWN, never resend
      }
      await this.commit(applySubmitResult(this.state, place, result, config, now), now, out);
    }
    return out;
  }

  /** Stamp audit, persist (write-ahead), then make it the in-memory truth and dispatch non-order commands. */
  private async commit(step: Step, now: Ms, out: HandleResult): Promise<void> {
    const { state, entries } = stampAudit(step.state, step.audit, now);
    await this.deps.store.save(state);
    this.state = state;
    out.audit.push(...entries);
    out.commands.push(...step.commands);
    this.auditLog.push(...entries);
    this.commandLog.push(...step.commands);
    for (const cmd of step.commands) {
      if (cmd.type === 'CANCEL_ORDER') {
        this.assertWritePermitted(cmd);
        await this.deps.adapter.cancel(cmd);
      } else if (cmd.type === 'RECONCILE_ORDER') {
        await this.deps.adapter.reconcile(cmd); // read-only: allowed in every mode
      }
    }
  }

  /** Defence in depth for R-MOD-03/04/05: the core already obeys the matrix; the shell refuses to send otherwise. */
  private assertWritePermitted(cmd: Command): void {
    const action = cmd.type === 'CANCEL_ORDER' ? 'CANCEL' : cmd.type === 'PLACE_ORDER' ? cmd.side : 'RECONCILE';
    if (!permits(this.state.mode, action)) {
      throw new Error(`invariant: mode ${this.state.mode} does not permit ${action} (${cmd.commandId})`);
    }
  }
}
