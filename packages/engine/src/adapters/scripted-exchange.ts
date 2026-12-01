import type {
  AdapterScript,
  CancelOrderCommand,
  EngineEvent,
  ExchangeAdapter,
  FillEvent,
  Ms,
  PlaceOrderCommand,
  ReconcileOrderCommand,
  ScriptRule,
  ScriptStep,
  SubmitAck,
  WriteCommand,
} from '@kairos/contracts';

export interface ScriptedExchangeOptions {
  script?: AdapterScript;
  /** T4 seam: submit() resolves only when the test calls releaseAll(). */
  deferSubmit?: boolean;
}

const NO_SCRIPT: AdapterScript = { rules: [], defaultBehavior: 'NONE' };
/** FULL_FILL_AT_LIMIT timing (deterministic): fill after 100 ms, terminal after 200 ms. */
const DEFAULT_FILL: ScriptStep[] = [];

/**
 * Mock exchange (04-contracts §4.3). Local and deterministic: it records every write, returns an ACK
 * (never a fill, R-LED-01), and schedules scripted follow-up events (fills / outcomes) that the replay
 * runner or test harness feeds back into the engine. It contains no network code at all.
 */
export class ScriptedExchangeAdapter implements ExchangeAdapter {
  readonly writeLog: WriteCommand[] = [];
  readonly reconcileLog: ReconcileOrderCommand[] = [];
  private readonly script: AdapterScript;
  private readonly deferSubmit: boolean;
  private readonly ruleMatches: number[];
  private readonly scheduled: EngineEvent[] = [];
  private readonly pending: Array<() => void> = [];
  private readonly fillsByOrder = new Map<string, FillEvent[]>();
  private readonly outcomesByOrder = new Map<string, number>();

  constructor(options: ScriptedExchangeOptions = {}) {
    this.script = options.script ?? NO_SCRIPT;
    this.deferSubmit = options.deferSubmit ?? false;
    this.ruleMatches = this.script.rules.map(() => 0);
  }

  async submit(cmd: PlaceOrderCommand): Promise<SubmitAck> {
    this.writeLog.push(cmd);
    const rule = this.matchRule(cmd);
    const ack: SubmitAck = { orderId: cmd.orderId, accepted: rule?.ack?.accepted ?? true };
    if (ack.accepted) {
      const steps = rule?.then ?? (this.script.defaultBehavior === 'FULL_FILL_AT_LIMIT' ? fullFill(cmd) : DEFAULT_FILL);
      for (const step of steps) this.schedule(cmd, step);
    }
    if (!this.deferSubmit) return ack;
    return new Promise((resolve) => this.pending.push(() => resolve(ack)));
  }

  async cancel(cmd: CancelOrderCommand): Promise<void> {
    this.writeLog.push(cmd);
  }

  /** Read-only status query: NOT a write, so it is not in writeLog. */
  async reconcile(cmd: ReconcileOrderCommand): Promise<void> {
    this.reconcileLog.push(cmd);
  }

  /** Resolve every deferred submit (deferSubmit mode). */
  releaseAll(): void {
    for (const resolve of this.pending.splice(0)) resolve();
  }

  get pendingSubmits(): number {
    return this.pending.length;
  }

  /** Remove and return scheduled events received at or before `untilMs`, by receivedAtMs then schedule order. */
  takeDue(untilMs: Ms): EngineEvent[] {
    const due = this.scheduled.filter((e) => e.receivedAtMs <= untilMs).sort((a, b) => a.receivedAtMs - b.receivedAtMs);
    for (const e of due) this.scheduled.splice(this.scheduled.indexOf(e), 1);
    return due;
  }

  /** Earliest scheduled receive time, or null when nothing is pending. */
  nextDueAt(): Ms | null {
    return this.scheduled.reduce<Ms | null>(
      (min, e) => (min === null || e.receivedAtMs < min ? e.receivedAtMs : min),
      null,
    );
  }

  /** First rule whose filter matches and whose `nth` (1-based count of orders matching that filter) is hit. */
  private matchRule(cmd: PlaceOrderCommand): ScriptRule | undefined {
    let chosen: ScriptRule | undefined;
    this.script.rules.forEach((rule, i) => {
      const { side, ticker, nth } = rule.match;
      if ((side !== undefined && side !== cmd.side) || (ticker !== undefined && ticker !== cmd.ticker)) return;
      const count = (this.ruleMatches[i] ?? 0) + 1;
      this.ruleMatches[i] = count;
      if (chosen === undefined && (nth === undefined || nth === count)) chosen = rule;
    });
    return chosen;
  }

  private schedule(cmd: PlaceOrderCommand, step: ScriptStep): void {
    const at = cmd.issuedAtMs + step.afterMs;
    const fills = this.fillsByOrder.get(cmd.orderId) ?? [];
    this.fillsByOrder.set(cmd.orderId, fills);
    const outcomeN = (this.outcomesByOrder.get(cmd.orderId) ?? 0) + 1;
    switch (step.do) {
      case 'FILL': {
        const fill: FillEvent = {
          kind: 'FILL',
          fillId: step.fillId ?? `${cmd.orderId}-f${fills.length + 1}`,
          orderId: cmd.orderId,
          side: cmd.side,
          qty: step.qty,
          priceCents: step.priceCents,
          feeCents: step.feeCents ?? step.qty, // mock fee: 1¢ per contract
          executedAtMs: at,
          receivedAtMs: at + (step.receivedDelayMs ?? 0),
        };
        fills.push(fill);
        this.scheduled.push(fill);
        return;
      }
      case 'DUPLICATE_LAST_FILL': {
        const last = fills.at(-1);
        if (last !== undefined) this.scheduled.push({ ...last, receivedAtMs: at });
        return;
      }
      case 'TERMINAL':
      case 'UNKNOWN':
        this.outcomesByOrder.set(cmd.orderId, outcomeN);
        this.scheduled.push({
          kind: 'ORDER_OUTCOME',
          id: `${cmd.orderId}-o${outcomeN}`,
          orderId: cmd.orderId,
          status: step.do,
          ...(step.do === 'TERMINAL' ? { cumulativeFilledQty: step.cumulativeFilledQty } : {}),
          receivedAtMs: at,
        });
        return;
    }
  }
}

function fullFill(cmd: PlaceOrderCommand): ScriptStep[] {
  return [
    { do: 'FILL', qty: cmd.qty, priceCents: cmd.limitPriceCents, afterMs: 100 },
    { do: 'TERMINAL', cumulativeFilledQty: cmd.qty, afterMs: 200 },
  ];
}
