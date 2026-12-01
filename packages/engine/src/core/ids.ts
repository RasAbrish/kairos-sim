import type { EngineState } from '@kairos/contracts';

/*
 * Deterministic ids from monotonic counters in persisted state (never random, never clock-based),
 * so a replay produces byte-identical ids and a restored engine never reuses one.
 */

const pad = (n: number): string => String(n).padStart(6, '0');

/** Next intent: `int-000005` with its stable client order id `ord-000005` (never re-sent). */
export function nextIntentIds(state: EngineState): { state: EngineState; intentId: string; orderId: string } {
  const n = state.counters.intent + 1;
  return {
    state: { ...state, counters: { ...state.counters, intent: n } },
    intentId: `int-${pad(n)}`,
    orderId: `ord-${pad(n)}`,
  };
}

/** Next command id: `cmd-000017`. */
export function nextCommandId(state: EngineState): { state: EngineState; commandId: string } {
  const n = state.counters.command + 1;
  return { state: { ...state, counters: { ...state.counters, command: n } }, commandId: `cmd-${pad(n)}` };
}
