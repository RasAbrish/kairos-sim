import {
  type AdapterScript,
  type AuditEntry,
  DEFAULT_CONFIG,
  type EngineEvent,
  type EngineState,
  type HandleResult,
  type PlaceOrderCommand,
  type RiskConfig,
} from '@kairos/contracts';
import { Engine, type Gate, ManualClock, MemoryStore, ScriptedExchangeAdapter } from '../../src/index.ts';
import { T0 } from './builders.ts';
import { assertInvariants } from './invariants.ts';
import { seedState } from './seeds.ts';

export interface Harness {
  engine: Engine;
  adapter: ScriptedExchangeAdapter;
  clock: ManualClock;
  store: MemoryStore;
  config: RiskConfig;
  /** Handle events in order: clock := receivedAtMs, deliver due adapter events first, check invariants after each. */
  run(events: EngineEvent[]): Promise<HandleResult[]>;
  /** Every audit entry since the engine started. */
  audit(): readonly AuditEntry[];
  codes(): string[];
  /** PLACE_ORDER writes the adapter actually received. */
  places(): PlaceOrderCommand[];
  state(): Readonly<EngineState>;
  check(): void;
}

export async function makeEngine(
  o: { seed?: EngineState; script?: AdapterScript; deferSubmit?: boolean; gate?: Gate; config?: RiskConfig } = {},
): Promise<Harness> {
  const config = o.config ?? DEFAULT_CONFIG;
  const seed = o.seed ?? seedState();
  const clock = new ManualClock(T0);
  const store = new MemoryStore();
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
  const openingCashD = seed.day.openingCashD;
  const check = () => assertInvariants(engine.getState(), config, { openingCashD });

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
  };
}

/** Let every queued microtask / gate continuation run (test-only; engine code never sleeps). */
export const flushMicrotasks = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
