# 04 · Contracts ("API" surface)

There is **no HTTP API** (not required, not rewarded). The contracts are:

| #   | Contract                     | Producer → Consumer       | Source of truth               |
| --- | ---------------------------- | ------------------------- | ----------------------------- |
| C1  | Engine programmatic API      | tests / replay → engine   | §4.1                          |
| C2  | Input event schema           | fixtures → engine         | `contracts/types.ts` §1       |
| C3  | Command schema               | engine → adapter          | `contracts/types.ts` §2       |
| C4  | Adapter port + script format | engine ↔ scripted adapter | `contracts/types.ts` §3, §4.3 |
| C5  | Durable state file           | engine ↔ `state.json`     | `contracts/types.ts` §4       |
| C6  | Scenario fixture file        | author → replay CLI       | §4.4                          |
| C7  | Replay CLI                   | developer → CLI           | §4.5                          |
| C8  | Snapshot / trace export      | CLI → panel & reviewers   | `contracts/types.ts` §7, §4.6 |

## 4.1 Engine API (C1)

```ts
import { Engine } from '@kairos/engine';

const engine = await Engine.create({
  config: DEFAULT_CONFIG,          // RiskConfig
  clock,                           // Clock (ManualClock in tests/replay)
  adapter,                         // ExchangeAdapter (ScriptedExchangeAdapter)
  store,                           // StateStore (JsonFileStore | MemoryStore in tests)
  initialState?: EngineState,      // or seed via seedState() helper
});

const r: HandleResult = await engine.handle(event);   // { commands, audit }
engine.getState(): Readonly<EngineState>;            // deep-frozen in dev/test
engine.snapshot(meta): Snapshot;                     // UI contract
await engine.save();
const restored = await Engine.load({ config, clock, adapter, store }); // runs restore pass
```

Guarantees
- `handle` is safe to call concurrently; capacity-mutating work is serialized by `AdmissionGate`.
- Same inputs + same clock ⇒ byte-identical state, commands, audit (determinism test).
- `handle` never throws for bad market data — it audits `EVENT_REJECTED`. It throws only on programmer
  errors (invariant violations), which tests treat as failures.

### Invariants (checked after every handle in tests via `assertInvariants(state)`)
- `Σ reservation.remaining ≥ 0` for every reservation; `freeCash = C − Σ remaining ≥ 0`.
- `filledBuysToday + pendingEntrySlots ≤ 100`.
- `activeSlots ≤ 20`; at most one non-CLOSED intent or open position per ticker (BUY side).
- `position.ownedQty ≥ 0`; `Σ in-flight sell qty ≤ ownedQty`.
- `exposure.total ≤ cap` and `exposure.game[g] ≤ gameCap` **at admission time**.
- `day.openingCashD` unchanged within a day.

## 4.2 Events & commands (C2, C3)
See `contracts/types.ts`. Adaptations vs the brief's suggested shapes (document in README):
- Added `kind` discriminator to every event; `gameId` on BOOK (needed for per-game exposure without a lookup).
- `ORDER_OUTCOME.cumulativeFilledQty` on TERMINAL so the engine knows whether fills are still in transit
  (prevents releasing a reservation for a fill that has executed but not yet been received).
- Added `VALUATION` (fixture-supplied conservative L), `EXTERNAL_FLOW` (F and C together), `TICK` (clock).
- `OPERATOR.action` limited to PAUSE / STOP / RESUME. Initial mode comes from the seed.

### Example events
```json
{"kind":"TRADE","id":"tr-1","ticker":"KXGAME-A","gameId":"G1","seq":1,"executedAtMs":1767268801000,"receivedAtMs":1767268801000,"priceCents":79}
{"kind":"BOOK","id":"bk-1","ticker":"KXGAME-A","gameId":"G1","seq":1,"executedAtMs":1767268804500,"receivedAtMs":1767268804500,"yesBids":[[79,10]],"noBids":[[20,10]]}
{"kind":"FILL","fillId":"f-1","orderId":"ord-000001","side":"BUY","qty":6,"priceCents":80,"feeCents":6,"executedAtMs":1767268805100,"receivedAtMs":1767268805150}
{"kind":"ORDER_OUTCOME","id":"oo-1","orderId":"ord-000001","status":"TERMINAL","cumulativeFilledQty":6,"receivedAtMs":1767268805200}
{"kind":"OPERATOR","id":"op-1","action":"PAUSE","receivedAtMs":1767268900000}
```

### Example command
```json
{"type":"PLACE_ORDER","commandId":"cmd-000001","intentId":"int-000001","orderId":"ord-000001","ledger":"PRODUCTION","ticker":"KXGAME-A","gameId":"G1","side":"BUY","tif":"IOC","limitPriceCents":80,"qty":6,"issuedAtMs":1767268805000}
```

## 4.3 Scripted adapter (C4)

```ts
interface AdapterScript {
  // matched in order against each PLACE_ORDER the adapter receives
  rules: Array<{
    match: { side?: 'BUY'|'SELL'; ticker?: string; nth?: number };  // nth = n-th matching order (1-based)
    ack?: { accepted: boolean };                                       // default accepted
    then: Array<
      | { do: 'FILL'; qty: number; priceCents: number; feeCents?: number; afterMs: number; receivedDelayMs?: number; fillId?: string }
      | { do: 'TERMINAL'; cumulativeFilledQty: number; afterMs: number }
      | { do: 'UNKNOWN'; afterMs: number }
      | { do: 'DUPLICATE_LAST_FILL'; afterMs: number }
    >;
  }>;
  defaultBehavior: 'NONE' | 'FULL_FILL_AT_LIMIT';
}
```
- On `submit()` the adapter records the command in `writeLog`, returns an **ack** (not a fill), and schedules
  follow-up events into the runner's queue at `issuedAtMs + afterMs` (deterministic `fillId` = `${orderId}-f${n}` unless given).
- Fee defaults to `qty × 1¢`.
- `deferSubmit: true` option returns a controllable promise (for T4 concurrency tests).
- **No network code exists anywhere in the adapter.** A lint rule bans `fetch`, `http`, `https`, `net`, `ws` imports in `packages/engine`.

## 4.4 Scenario fixture file (C6)

```json
{
  "$schema": "../../packages/contracts/schemas/scenario.schema.json",
  "name": "representative-day",
  "description": "arm → cross → buy 6 → stop → partial exit → retry → pause",
  "seed": {
    "mode": "LIVE",
    "day": { "utcDate": "2026-01-01", "openingCashD": 50000, "openingEquityE0": 50000, "filledBuysToday": 0, "grossBuySpendCents": 0 },
    "ledger": { "cashCents": 50000, "externalNetFlowsCents": 0 },
    "positions": [], "intents": [], "reservations": []
  },
  "adapterScript": "../scripts/representative.json",
  "events": [ /* EngineEvent[] — runner stable-sorts by receivedAtMs, then file order */ ]
}
```

## 4.5 Replay CLI (C7)

```
pnpm replay <scenario.json> [--out out/<name>] [--to-panel] [--save-state] [--restart-at <eventId>]

  --out          directory for snapshot.json, trace.jsonl, commands.json, state.json (default out/<name>)
  --to-panel     also copy snapshot.json to apps/panel/public/snapshot.json
  --save-state   persist state.json after every mutating event (JsonFileStore)
  --restart-at   simulate a process restart right before <eventId>: drop engine, Engine.load() from disk
exit codes: 0 ok · 1 invalid fixture (zod error printed) · 2 invariant violation
```
Console output: one line per audit entry, e.g.
```
+00:05.000  KXGAME-A  SIGNAL   CROSSING          prev=79 now=80 armExpires=+01:01.000
+00:05.000  KXGAME-A  COMMAND  DISPATCHED        BUY IOC 6 @80 ord-000001 reserve=486
+00:12.000  KXGAME-B  SKIP     ASK_ABOVE_CAP     ask=81 cap=80 cooldownUntil=+01:12.000
```

## 4.6 Export (C8)
- `snapshot.json` — `Snapshot` (types.ts §7). Validated with zod by the panel.
- `trace.jsonl` — one JSON object per line: `{ t, event, commands[], audit[] }` per handled event.
- `commands.json` — flat list of every command (writes + reconcile), with `ledger` field.
- `state.json` — final `EngineState` (same format as the store).
- Commit one **representative** export under `out/representative/` (deliverable R-DEL-04).
