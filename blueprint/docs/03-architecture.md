# 03 · System Architecture

## 3.1 Style: Functional core, imperative shell (hexagonal)
- **Core** = pure, synchronous decision functions over `EngineState` (no I/O, no clock reads, no randomness).
  Easy to unit-test and to explain in the 30-min walkthrough.
- **Shell** = `Engine` class that owns state, the serial admission gate, the adapter port, the store port
  and the injected clock.
- **Adapters** = `ScriptedExchangeAdapter`, `JsonFileStore`, `ManualClock`. Swappable by interface.
- **Apps** = `replay` CLI (writes snapshot + trace) and `panel` (React, reads snapshot JSON). The panel
  imports **types only** from `@kairos/contracts` — it never imports engine logic.

```mermaid
flowchart LR
  subgraph Fixtures["fixtures/ (JSON, local only)"]
    F1[scenario streams]
    F2[adapter scripts]
    F3[ledger seeds]
  end

  subgraph CLI["apps/replay (Node CLI)"]
    R[ReplayRunner<br/>orders events by receivedAtMs<br/>advances ManualClock]
    X[Exporter<br/>snapshot.json + trace.jsonl]
  end

  subgraph Engine["packages/engine"]
    direction TB
    SH[Engine shell<br/>handle(event): Promise&lt;HandleResult&gt;]
    G[AdmissionGate<br/>serial async mutex]
    subgraph Core["pure core (sync)"]
      H[hygiene<br/>dedupe · seq · age · future]
      S[signal<br/>arm · cross · cooldown]
      Z[sizing<br/>budget · ask depth · sell depth]
      LG[ledger<br/>reserve · fill · release · exposure]
      EX[exit<br/>B q · latch · sell price]
      M[modes<br/>permissions · pause · halt]
      RK[risk<br/>daily loss · halt]
    end
    P[(ports)]
  end

  subgraph Adapters["packages/engine/src/adapters"]
    A[ScriptedExchangeAdapter<br/>fills · partial · zero · UNKNOWN<br/>writeLog]
    ST[JsonFileStore<br/>atomic tmp+rename · zod]
    CK[ManualClock]
  end

  subgraph UI["apps/panel (React + Vite)"]
    Q[TanStack Query<br/>fetch /snapshot.json + zod]
    V[shadcn/ui cards · TanStack Table]
  end

  F1 --> R
  F2 --> A
  F3 --> SH
  R -->|events| SH
  SH --> H --> S --> G
  G --> Z --> LG
  SH --> EX
  SH --> M
  SH --> RK
  SH -->|commands| A
  A -->|fills / outcomes (scheduled events)| R
  SH <-->|save / load| ST
  SH -.now().-> CK
  SH --> X
  X -->|out/snapshot.json| Q --> V
```

## 3.2 Repository layout (pnpm workspace)

```
kairos-sim/
├─ package.json                 # workspace scripts: test, replay, panel, typecheck, lint
├─ pnpm-workspace.yaml
├─ pnpm-lock.yaml               # committed (deliverable)
├─ .nvmrc                       # 24 (Node 24 LTS); README states supported runtime
├─ tsconfig.base.json           # strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes
├─ biome.json                   # lint + format
├─ CLAUDE.md                    # agent instructions (this pack)
├─ blueprint/                   # this spec pack (docs, contracts, design, fixtures-spec, templates)
├─ README.md                    # install / test / replay / UI, checklist T1–T6, time, limitations
├─ DESIGN.md                    # chosen UI option (copied from blueprint/design/options/*)
├─ docs/
│  ├─ notes/A-requirement-review.md
│  ├─ notes/B-rollover-and-production-readiness.md
│  ├─ AI-DISCLOSURE.md
│  └─ diagrams/kairos-architecture.drawio
├─ packages/
│  ├─ contracts/                # types + zod schemas (events, commands, state, snapshot, config)
│  │  └─ src/{types.ts,config.ts,schemas.ts,index.ts}
│  └─ engine/
│     ├─ src/
│     │  ├─ core/               # PURE. no async, no I/O
│     │  │  ├─ hygiene.ts       # R-EVT-*
│     │  │  ├─ signal.ts        # R-SIG-*
│     │  │  ├─ book.ts          # ask from NO bids, depth, proceeds B(q), best bid
│     │  │  ├─ sizing.ts        # R-ENT-03/04
│     │  │  ├─ admission.ts     # R-ENT-06 checks (pure) → AdmissionDecision
│     │  │  ├─ ledger.ts        # reserve, applyFill, release, exposure, freeCash
│     │  │  ├─ exit.ts          # R-EXT-*
│     │  │  ├─ modes.ts         # permission matrix, PAUSE/STOP/RESUME
│     │  │  ├─ risk.ts          # daily loss, halt
│     │  │  ├─ day.ts           # UTC day, baseline (rollover optional)
│     │  │  ├─ reasons.ts       # reason code → human message
│     │  │  └─ ids.ts           # deterministic id generation from counters
│     │  ├─ shell/
│     │  │  ├─ engine.ts        # Engine class: handle(), save(), load(), snapshot()
│     │  │  ├─ admission-gate.ts# serial async mutex (≈25 lines, own code)
│     │  │  └─ audit.ts         # AuditLog builder
│     │  ├─ adapters/
│     │  │  ├─ scripted-exchange.ts
│     │  │  ├─ json-file-store.ts
│     │  │  └─ manual-clock.ts
│     │  ├─ snapshot.ts         # EngineState → Snapshot (UI contract)
│     │  └─ index.ts
│     └─ test/
│        ├─ helpers/            # builders: trade(), book(), fill(), seedState(), T0
│        ├─ t1-signal.test.ts … t6-modes-halt.test.ts
│        └─ unit/               # book.ts, sizing.ts, ledger.ts pure-function tests
├─ apps/
│  ├─ replay/
│  │  └─ src/{cli.ts,runner.ts,export.ts}
│  └─ panel/                    # React 19 + Vite + Tailwind v4 + shadcn/ui
│     ├─ public/snapshot.json   # copied by `pnpm replay --to-panel`
│     └─ src/{main.tsx,App.tsx,lib/,components/,features/status/}
├─ fixtures/
│  ├─ scenarios/                # end-to-end replay streams (demo + representative trace)
│  └─ scripts/                  # adapter scripts referenced by scenarios
└─ out/                         # git-ignored except out/representative/ (deliverable trace)
```

## 3.3 Engine shell — processing pipeline

```
handle(event)                      ← called by replay or tests (may be concurrent)
 1. clock.now()                    (replay already advanced it to event.receivedAtMs)
 2. hygiene(event)                 → reject? audit EVENT_REJECTED, return
 3. route by kind
    TRADE     → signal.onTrade() → if CROSSING → admit() [async, gated]
    BOOK      → store book; exit.evaluateAll(ticker) → maybe SELL
    FILL      → ledger.applyFill() (idempotent) → position/exit updates → risk.evaluate()
    OUTCOME   → ledger.onOutcome() → release/cooldown/RETRY_WAIT/UNKNOWN
    OPERATOR  → modes.apply() → cancels if permitted
    VALUATION → risk.evaluate()
    EXT_FLOW  → ledger.externalFlow() → risk.evaluate()
    TICK      → timers (cooldown expiry, exit retry eligibility, STOPPING→OFF)
 4. persist (save) after any state change that created/changed an intent or reservation
 5. return { commands, audit }
```

### Admission (the one serialized boundary)
```
admit(ticker) = gate.runExclusive(async () => {
   decision = admission.check(state, ticker, book, config, now)   // pure: all guards
   if (!decision.ok) { audit SKIP/BLOCK; startCooldown; return }
   state = ledger.reserve(state, decision)          // slot + max debit, intent PENDING_SUBMIT
   await store.save(state)                          // write-ahead BEFORE dispatch
   ack = await adapter.submit(placeOrderCmd)        // ack ≠ fill
   state = markSubmitted(state, ack)                // SUBMITTED
   await store.save(state)
})
```
- Everything that reads-then-writes capacity (quota, cash, spend, exposure, slots) happens **inside** the gate.
- Because the gate awaits `submit()`, a second concurrent crossing sees the first reservation (T4-01).
- Exits use the same gate (prevents double sells under concurrency).
- `AdmissionGate` is ~25 lines of own code (promise-chain mutex) so it can be explained line by line;
  `async-mutex` is an acceptable alternative if disclosed.

### Persistence
- `JsonFileStore.save`: `JSON.stringify(state)` → write `state.json.tmp` → `fsync` → `rename` (atomic on POSIX).
- `load`: parse → zod validate → `schemaVersion === 1` → **restore pass**:
  - intents in `PENDING_SUBMIT` / `SUBMITTED` / `UNKNOWN` → `UNKNOWN`, keep reservations & slots.
  - emit `RECONCILE_ORDER` (read-only) per unknown intent.
  - `recovery.resumeRequired = true` if any intents were open OR always on restart (configurable; default **always**).
  - `riskHalt`, exit latches, stopRefs, books, signals restored verbatim.

## 3.4 Mode permission matrix (single source of truth: `core/modes.ts`)

| Mode | New BUY | SELL (latched exit) | CANCEL existing | RECONCILE (read) |
|---|---|---|---|---|
| LIVE | ✅ if not halted & no recovery gate | ✅ | ✅ | ✅ |
| EXIT_ONLY | ❌ | ✅ | ✅ (pending buys) | ✅ |
| STOPPING | ❌ | ❌ | ✅ (all existing) | ✅ |
| OFF | ❌ | ❌ | ❌ | ✅ (no write) |
| DEMO | ❌ production | ❌ production | ❌ production | ✅ |

`riskHalt.halted` is an **overlay**, not a mode: it removes BUY in every mode; LIVE→EXIT_ONLY on trigger.

## 3.5 Why this is safe (talking points for the walkthrough)
1. Pure core ⇒ each rule is a small function with its own unit test.
2. One gate ⇒ no TOCTOU between capacity check and reservation.
3. Write-ahead persistence ⇒ a crash after dispatch cannot lose an obligation; restart marks UNKNOWN.
4. Idempotency keys (event id, fill id, deterministic order id) ⇒ replays are no-ops.
5. Reason codes on every skip/block ⇒ the trace explains every non-action.
6. The UI reads an exported file ⇒ it cannot write anything, by construction.
