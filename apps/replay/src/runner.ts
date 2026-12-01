import {
  type AdapterScript,
  type AuditEntry,
  type Command,
  DEFAULT_CONFIG,
  type EngineEvent,
  type EngineState,
  type Ms,
  type RiskConfig,
  type Scenario,
  type Snapshot,
  type StateStore,
} from '@kairos/contracts';
import {
  assertInvariants,
  buildSnapshot,
  coldStartState,
  ENGINE_VERSION,
  Engine,
  ManualClock,
  MemoryStore,
  ScriptedExchangeAdapter,
} from '@kairos/engine';

export interface TraceRecord {
  t: Ms;
  event: EngineEvent | { kind: 'RESTART'; beforeEventId: string };
  commands: Command[];
  audit: AuditEntry[];
}

export interface ReplayResult {
  snapshot: Snapshot;
  trace: TraceRecord[];
  commands: Command[];
  audit: AuditEntry[];
  state: EngineState;
}

/** Exit code 2: the engine broke a safety invariant (a bug, never bad market data). */
export class InvariantViolation extends Error {}

export interface ReplayOptions {
  config?: RiskConfig;
  /** Defaults to an in-memory store; the CLI passes a JsonFileStore for --save-state / --restart-at. */
  store?: StateStore;
  /** Simulate a process restart right before this fixture event id (save → drop engine → Engine.load). */
  restartAt?: string;
}

/** Build the starting durable state from the fixture's seed (the documented subset of EngineState). */
export function stateFromSeed(scenario: Scenario, config: RiskConfig, now: Ms): EngineState {
  const base = coldStartState(config, now);
  const { seed } = scenario;
  return {
    ...base,
    mode: seed.mode,
    day: seed.day,
    ledger: {
      ...base.ledger,
      cashCents: seed.ledger.cashCents,
      externalNetFlowsCents: seed.ledger.externalNetFlowsCents,
      reservations: Object.fromEntries(seed.reservations.map((r) => [r.intentId, r])),
    },
    intents: Object.fromEntries(seed.intents.map((i) => [i.intentId, i])),
    positions: Object.fromEntries(seed.positions.map((p) => [p.ticker, p])),
  };
}

/**
 * Replay a scenario deterministically (R-DEL-01, R-EVT-06). Fixture events are stable-sorted by
 * receivedAtMs (then file order) and merged with the events the scripted adapter schedules (fills,
 * outcomes); on a time tie the already-scheduled venue event is delivered first. Before each event the
 * injected clock is set to its receivedAtMs. Invariants are checked after every event.
 */
export async function runScenario(
  scenario: Scenario,
  script: AdapterScript,
  opts: ReplayOptions = {},
): Promise<ReplayResult> {
  const config = opts.config ?? DEFAULT_CONFIG;
  const store = opts.store ?? new MemoryStore();
  const fixtureEvents = [...scenario.events].sort((a, b) => a.receivedAtMs - b.receivedAtMs);
  const clock = new ManualClock(fixtureEvents[0]?.receivedAtMs ?? scenario.events.length);
  const adapter = new ScriptedExchangeAdapter({ script });
  const initial = stateFromSeed(scenario, config, clock.now());
  let engine = await Engine.create({ config, clock, adapter, store, initialState: initial });
  const trace: TraceRecord[] = [];
  // R-ENT-09: D is frozen within a UTC day; a rollover (06 §6.7) starts a new frozen D.
  let frozen = { utcDate: initial.day.utcDate, openingCashD: initial.day.openingCashD };

  const handle = async (event: EngineEvent) => {
    clock.set(event.receivedAtMs);
    let r: Awaited<ReturnType<Engine['handle']>>;
    try {
      r = await engine.handle(event);
      const day = engine.getState().day;
      if (day.utcDate !== frozen.utcDate) frozen = { utcDate: day.utcDate, openingCashD: day.openingCashD };
      assertInvariants(engine.getState(), config, { openingCashD: frozen.openingCashD });
    } catch (err) {
      throw new InvariantViolation(
        `at ${event.kind} ${'id' in event ? event.id : event.fillId}: ${(err as Error).message}`,
      );
    }
    trace.push({ t: event.receivedAtMs, event, commands: r.commands, audit: r.audit });
  };

  let i = 0;
  while (i < fixtureEvents.length || adapter.nextDueAt() !== null) {
    const next = fixtureEvents[i];
    const due = adapter.nextDueAt();
    if (due !== null && (next === undefined || due <= next.receivedAtMs)) {
      for (const scheduled of adapter.takeDue(due)) await handle(scheduled);
      continue;
    }
    if (next === undefined) break;
    if (opts.restartAt !== undefined && 'id' in next && next.id === opts.restartAt) {
      // The venue (adapter, with its in-flight fills/outcomes) survives; the engine process does not.
      await engine.save();
      clock.set(next.receivedAtMs);
      engine = await Engine.load({ config, clock, adapter, store });
      const restored = engine.trace();
      trace.push({
        t: clock.now(),
        event: { kind: 'RESTART', beforeEventId: next.id },
        commands: [...restored.commands],
        audit: [...restored.audit],
      });
    }
    await handle(next);
    i += 1;
  }

  const commands = trace.flatMap((r) => r.commands);
  const audit = trace.flatMap((r) => r.audit);
  const state = engine.getState() as EngineState;
  const snapshot = buildSnapshot(state, { commands, audit }, config, {
    fixture: scenario.name,
    engineVersion: ENGINE_VERSION,
    generatedAtMs: clock.now(),
  });
  return { snapshot, trace, commands, audit, state };
}
