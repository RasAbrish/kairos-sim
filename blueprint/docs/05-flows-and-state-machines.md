# 05 · Flows & State Machines

All diagrams are Mermaid (render on GitHub / VS Code). An editable draw.io version of the architecture
is in `docs/diagrams/kairos-architecture.drawio` (the brief asks for draw.io if visuals are included).

## 5.1 Signal state machine (per ticker)

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> IDLE: first trade ≥80 (STARTUP_HIGH)
  IDLE --> ARMED: fresh ordered trade ≤79\narmExpires = exec + 60000
  ARMED --> ARMED: newer trade ≤79 (ARM_RENEWED)
  ARMED --> IDLE: crossing after expiry (ARM_EXPIRED)
  ARMED --> CONSUMED: prev <80 & now ≥80 & exec ≤ armExpires (CROSSING)
  CONSUMED --> [*]: admitted → intent (handled by intent/position machine)
  CONSUMED --> COOLDOWN: skip (any guard) / zero-fill / reject
  COOLDOWN --> IDLE: now ≥ cooldownUntil (needsNewLow = true)
  note right of COOLDOWN
    lows executed before cooldownUntil are ignored (NEEDS_NEW_LOW)
    position CLOSED also enters COOLDOWN
  end note
```
Rules
- Only **accepted** (fresh, ordered, non-duplicate, non-future) trades update `lastTradePriceCents`.
- Crossing requires `lastTradePriceCents < 80` **and** current `≥ 80`.
- While an intent/position exists on the ticker, crossings are audited `ACTIVE_INTENT_OR_POSITION`.

## 5.2 Entry flow (sequence)

```mermaid
sequenceDiagram
  autonumber
  participant R as ReplayRunner
  participant E as Engine shell
  participant C as Core (pure)
  participant G as AdmissionGate
  participant S as JsonFileStore
  participant A as ScriptedAdapter

  R->>E: handle(TRADE 80¢)
  E->>C: hygiene(event, now)
  C-->>E: ok
  E->>C: signal.onTrade()
  C-->>E: CROSSING (arm consumed)
  E->>G: runExclusive(admit)
  activate G
  G->>C: admission.check(state, book, now)
  Note over C: mode/halt/recovery · baseline · one intent per contract · unknown order<br/>book fresh · ask ≤80 · size q · sell depth ≥ q<br/>quota: filled+pending+1 ≤100 · slots ≤20 · cash · spend · exposure
  alt any guard fails
    C-->>G: Skip(code)
    G->>E: audit SKIP code, cooldown 60s
  else ok
    C-->>G: Admit(q, maxDebit=81q, bookRef)
    G->>C: ledger.reserve() → intent PENDING_SUBMIT
    G->>S: save(state)  (write-ahead)
    G->>A: submit(PLACE_ORDER BUY IOC q @80)
    A-->>G: ack (not a fill)
    G->>C: intent SUBMITTED
    G->>S: save(state)
  end
  deactivate G
  E-->>R: {commands, audit}
  A-->>R: scheduled FILL / ORDER_OUTCOME events
```

## 5.3 Fill & outcome reconciliation (BUY)

```mermaid
flowchart TD
  F[FILL event] --> D{fillId applied?}
  D -- yes --> DUP[audit FILL_DUPLICATE · no change]
  D -- no --> O{orderId known & side matches?}
  O -- no --> REJ[audit INVALID_EVENT]
  O -- yes --> Q{verified + qty ≤ plannedQty?}
  Q -- no --> REJ
  Q -- yes --> AP[cash −= qty·price + fee<br/>reservation.consumed += same<br/>day.grossBuySpend += same  ‹day of executedAt›]
  AP --> FF{first positive fill of order?}
  FF -- yes --> CNT[filledBuysToday += 1<br/>slot converted: holdsEntrySlot=false]
  FF -- no --> POS
  CNT --> POS[position.owned += qty<br/>entryCost/fees += …<br/>stopRef = proceeds of entry book for entryQty]
  POS --> T{intent TERMINAL_AWAITING_FILLS<br/>and verified == reported?}
  T -- yes --> CL[release remaining · intent CLOSED]
  T -- no --> END[done]

  OC[ORDER_OUTCOME] --> K{status}
  K -- UNKNOWN --> UK[intent UNKNOWN · keep reservation & slot<br/>block re-entry on contract]
  K -- TERMINAL --> RC{verified == cumulative?}
  RC -- yes --> REL[release maxDebit − consumed · CLOSED<br/>if cumulative == 0: release slot + cooldown]
  RC -- no --> AW[TERMINAL_AWAITING_FILLS<br/>release only (planned − cumulative)·81<br/>keep allowance for in-transit fills]
```

## 5.4 Exit machine (per position)

```mermaid
stateDiagram-v2
  [*] --> WATCHING: entry fill
  WATCHING --> WATCHING: fresh book, B(q) ≥ B_entry (equality = no exit)
  WATCHING --> WATCHING: stale/missing book (EXIT_BOOK_STALE, no mark)
  WATCHING --> LATCHED: fresh book, B(q) < B_entry (STOP_TRIGGERED)
  LATCHED --> SELL_PENDING: mode allows SELL & bids exist → IOC SELL\nlimit=max(1,bestYes−2) qty=owned−inflight
  LATCHED --> BLOCKED_NO_BIDS: fresh book, no YES bids
  BLOCKED_NO_BIDS --> SELL_PENDING: fresh book with bids
  SELL_PENDING --> SELL_UNKNOWN: outcome UNKNOWN
  SELL_UNKNOWN --> RETRY_WAIT: reconciled TERMINAL (owned > 0)
  SELL_PENDING --> RETRY_WAIT: TERMINAL, owned > 0
  SELL_PENDING --> CLOSED: owned == 0
  RETRY_WAIT --> SELL_PENDING: now − terminalAt ≥ 2000 & fresh book with bids
  CLOSED --> [*]: signal COOLDOWN 60s
  note left of LATCHED
    Latch never clears: rebound, partial sale,
    save/load, halt, mode change.
  end note
```

B(q) computation (`core/book.ts`)
```
proceeds(yesBids, q): walk bids best→worst, take min(levelQty, remaining) × price; unfillable remainder adds 0
B(q) = proceeds(fresh.yesBids, owned) / owned
trigger ⇔ proceedsNow × stopRef.qty < stopRef.proceeds × owned      // integer cross-multiplication
```

## 5.5 Mode machine

```mermaid
stateDiagram-v2
  LIVE --> EXIT_ONLY: PAUSE / loss halt
  EXIT_ONLY --> EXIT_ONLY: PAUSE (idempotent)
  EXIT_ONLY --> LIVE: RESUME (only if not halted)
  LIVE --> STOPPING: STOP (cancel existing orders)
  EXIT_ONLY --> STOPPING: STOP
  STOPPING --> OFF: no open orders remain
  OFF --> OFF: PAUSE / halt
  DEMO --> DEMO: PAUSE / halt (never activates production)
  STOPPING --> STOPPING: PAUSE / halt
```
Assumptions (documented in README): STOP from OFF/DEMO is a no-op; RESUME also clears the recovery gate
(`recovery.resumeRequired`) without changing mode; initial mode comes from seed (default `OFF` on a cold
start with no seed — safest).

## 5.6 Restart / recovery flow

```mermaid
sequenceDiagram
  participant P as Process #1
  participant S as state.json
  participant P2 as Process #2
  participant A as Adapter (fresh)
  P->>S: save (intent PENDING_SUBMIT, reservation 486)
  P->>P: dispatch… crash / UNKNOWN
  P2->>S: load + zod validate
  P2->>P2: restore pass: open intents → UNKNOWN, keep reservations/slots
  P2->>A: RECONCILE_ORDER (read-only; no PLACE_ORDER resent)
  P2->>P2: recovery.resumeRequired = true → all buys blocked
  Note over P2: fills/outcomes reconcile idempotently<br/>OPERATOR RESUME → buys allowed again (not on UNKNOWN contracts)
```

## 5.7 Loss halt flow
```
on VALUATION | FILL | EXTERNAL_FLOW:
  if valuation missing or stale → no evaluation (never assume L=0)
  loss = max(0, E0 + F − C − L)
  if loss ≥ bps(E0, 500) and !halted:
      riskHalt = { halted: true, atMs: now, lossCents: loss }   → persist immediately
      if mode == LIVE → EXIT_ONLY (+ cancel pending buys)
      audit HALT_TRIGGERED
  never: auto-sell untriggered positions, clear halt on recovery/deposit/restart/RESUME
```
