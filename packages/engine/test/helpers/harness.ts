import {
  type AdapterScript,
  type AuditEntry,
  DEFAULT_CONFIG,
  type EngineEvent,
  type EngineState,
  type HandleResult,
  type PlaceOrderCommand,
  type RiskConfig,
  type StateStore,
} from '@kairos/contracts';
import { Engine, type Gate, ManualClock, MemoryStore, ScriptedExchangeAdapter } from '../../src/index.ts';
import { T0 } from './builders.ts';
import { assertInvariants } from './invariants.ts';
import { seedState } from './seeds.ts';

export interface Harness {
  engine: Engine;
  adapter: ScriptedExchangeAdapter;
  clock: ManualClock;
  store: StateStore;
  config: RiskConfig;
  /** Handle events in order: clock := receivedAtMs, deliver due adapter events first, check invariants after each. */
  run(events: EngineEvent[]): Promise<HandleResult[]>;
  /** Every audit entry since this engine instance started. */
  audit(): readonly AuditEntry[];
  codes(): string[];
  /** PLACE_ORDER writes this instance's adapter actually received. */
  places(): PlaceOrderCommand[];
  state(): Readonly<EngineState>;
  check(): void;
  /**
   * Simulate a process restart at `at`: drop this engine and adapter, then Engine.load() from the SAME store
   * with a FRESH adapter (empty writeLog). Returns a harness bound to the restored engine.
   */
  restart(at: number, o?: { script?: AdapterScript }): Promise<Harness>;
}

interface Parts {
  engine: Engine;
  adapter: ScriptedExchangeAdapter;
  clock: ManualClock;
  store: StateStore;
  config: RiskConfig;
  openingCashD: number;
}

function wrap(p: Parts): Harness {
  const { engine, adapter, clock, store, config, openingCashD } = p;
  // R-ENT-09: D is frozen within a UTC day; a rollover (06 §6.7) may set a new D for the new day.
  let frozen = { utcDate: engine.getState().day.utcDate, openingCashD };
  const check = () => {
    const s = engine.getState();
    if (s.day.utcDate !== frozen.utcDate) frozen = { utcDate: s.day.utcDate, openingCashD: s.day.openingCashD };
    assertInvariants(s, config, { openingCashD: frozen.openingCashD });
  };
  const handleOne = async (e: EngineEvent): Promise<HandleResult> => {
    clock.set(e.receivedAtMs);
    const r = await engine.handle(e);
    check();
    return r;
  };
  return {
    engine,
    adapter,
    clock,
    store,
    config,
    async run(events) {
      const results: HandleResult[] = [];
      for (const e of events) {
        for (const due of adapter.takeDue(e.receivedAtMs)) results.push(await handleOne(due));
        results.push(await handleOne(e));
      }
      return results;
    },
    audit: () => engine.trace().audit,
    codes: () => engine.trace().audit.map((a) => a.code),
    places: () => adapter.writeLog.filter((c): c is PlaceOrderCommand => c.type === 'PLACE_ORDER'),
    state: () => engine.getState(),
    check,
    async restart(at, o = {}) {
      clock.set(at);
      const fresh = new ScriptedExchangeAdapter(o.script !== undefined ? { script: o.script } : {});
      const restored = await Engine.load({ config, clock, adapter: fresh, store });
      const h = wrap({ ...p, engine: restored, adapter: fresh });
      h.check();
      return h;
    },
  };
}

export async function makeEngine(
  o: {
    seed?: EngineState;
    script?: AdapterScript;
    deferSubmit?: boolean;
    gate?: Gate;
    config?: RiskConfig;
    store?: StateStore;
  } = {},
): Promise<Harness> {
  const config = o.config ?? DEFAULT_CONFIG;
  const seed = o.seed ?? seedState();
  const clock = new ManualClock(T0);
  const store = o.store ?? new MemoryStore();
  const adapter = new ScriptedExchangeAdapter({
    ...(o.script !== undefined ? { script: o.script } : {}),
    deferSubmit: o.deferSubmit ?? false,
  });
  const engine = await Engine.create({
    config,
    clock,
    adapter,
    store,
    initialState: seed,
    ...(o.gate !== undefined ? { gate: o.gate } : {}),
  });
  return wrap({ engine, adapter, clock, store, config, openingCashD: seed.day.openingCashD });
}

/** Let every queued microtask / gate continuation run (test-only; engine code never sleeps). */
export const flushMicrotasks = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Yield to the event loop until `cond()` holds (real file I/O needs more than one turn). Test-only. */
export async function waitFor(cond: () => boolean, maxTurns = 1_000): Promise<void> {
  for (let i = 0; i < maxTurns; i++) {
    if (cond()) return;
    await flushMicrotasks();
  }
  throw new Error('waitFor: condition not met');
}
