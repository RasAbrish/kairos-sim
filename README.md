<div align="center">

# 🛡️ Kairos · Safe Trading Simulation

**A local, deterministic prototype of the Kairos Scenario 1 trading engine, with a read-only status panel.**

Every buy is guarded, every skip has exactly one reason, money is integer cents, and a restart fails closed.

![Node](https://img.shields.io/badge/Node.js-24_LTS-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.0_strict-3178C6?logo=typescript&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-12.16-F69220?logo=pnpm&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)
![Vitest](https://img.shields.io/badge/tests-251_passing-6E9F18?logo=vitest&logoColor=white)
![Network](https://img.shields.io/badge/runtime_network-none-171717)

> ⚠️ **Simulation only.** Not connected to any exchange; no credentials, no network at runtime, no deployment.
> "LIVE" is only a simulated mode name. **Not production-ready**: see [Known limitations](#-known-limitations) and Note B §B.5.

> 👤 **Built by me, assisted by AI.** I set the scope and safety rules, directed every phase, made the product
> decisions, and reviewed all code, tests and docs (about 1 hour of review). Claude Code was my assistant and
> generated most of the code from my instructions. Details: [Authorship & AI assistance](#-authorship--ai-assistance).

<img src="docs/images/panel-light.png" alt="Read-only status panel, light theme" width="49%" />
<img src="docs/images/panel-dark.png" alt="Read-only status panel, dark theme" width="49%" />

</div>

---

## 📚 Contents
- [👤 Authorship & AI assistance](#-authorship--ai-assistance)
- [🚀 Quick start](#-quick-start)
- [🎬 How to demo it](#-how-to-demo-it)
- [🧰 Tech stack](#-tech-stack)
- [🏗️ Architecture](#️-architecture)
- [🗂️ Project map](#️-project-map)
- [📈 The representative day](#-the-representative-day)
- [🖥️ The status panel](#️-the-status-panel)
- [🧪 Testing](#-testing)
- [🔒 Safety rules enforced in code](#-safety-rules-enforced-in-code)
- [📝 Assumptions](#-assumptions)
- [✅ Checklist (T1–T6)](#-checklist-t1t6)
- [⏱️ Time spent](#️-time-spent)
- [⚠️ Known limitations](#-known-limitations)
- [📦 Deliverables](#-deliverables)

---

## 👤 Authorship & AI assistance

| | Me (the candidate) | Claude Code (AI assistant) |
|---|---|---|
| 🎯 Scope & rules | prepared the planning pack and the project rules (`CLAUDE.md`): hard safety rules, one test per AC, phase-by-phase gates | followed them |
| 🧭 Direction | started and accepted each phase P0–P8 only after its gate was green | implemented each phase as directed |
| 💻 Code & tests | reviewed every module and test; asked for changes after reviewing the panel | generated most of the code and tests |
| 🧠 Decisions | Note A from the brief alone; panel layout, filters, theme picker and row details; removed a login/deploy version that broke the brief's boundaries; implemented rollover; kept the DEMO ledger disclosed | proposed assumptions A17–A32 where the spec was silent, for my review |
| 📝 Docs | own Notes A and B and this README; checked the numbers | drafted the text and re-derived the arithmetic by script |
| 🔍 Review | about 1 hour reviewing all code, tests, assumptions and notes | n/a |

Full disclosure, including how every AI contribution was validated: [`docs/AI-DISCLOSURE.md`](docs/AI-DISCLOSURE.md).

---

## 🚀 Quick start

**Requirements:** Node.js **24 LTS** (`.nvmrc`; `engines` allows ≥ 22.12) and **pnpm 12.16.1** (`packageManager` field).
Install needs the npm registry once; nothing else ever touches the network.

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm replay:demo
```

```bash
pnpm panel
```

Then open **http://localhost:5173**. That's the whole demo: no accounts, no server, no keys.

<details>
<summary><b>All commands</b></summary>

| Command | What it does |
|---|---|
| `pnpm install` | installs dependencies (only `esbuild` may run an install script) |
| `pnpm test` | T1–T6 acceptance tests + unit + replay + panel tests, offline |
| `pnpm typecheck` | `tsc` across every workspace package |
| `pnpm lint` | Biome lint + format check |
| `pnpm check:no-network` | static guard: no network modules or globals, no `Date.now` / `Math.random` / timers in the engine, no `.env` files |
| `pnpm replay:demo` | replays the representative day → `out/representative/*` and copies `snapshot.json` into the panel |
| `pnpm replay:rollover` | replays a buy that straddles UTC midnight → `out/rollover/*` (Note B with the mock's real numbers) |
| `pnpm replay <fixture> --out <dir> [--save-state] [--restart-at <eventId>]` | replays any fixture; `--restart-at` saves, rebuilds the engine from disk and continues |
| `pnpm panel` | Vite dev server for the read-only panel on port 5173 |
| `pnpm panel:build` | production build of the panel into `apps/panel/dist` |
| `pnpm coverage` | engine coverage report (v8) |

Replay exit codes: `0` ok · `1` invalid fixture (zod issues printed) · `2` invariant violation.

To try Node 24 without installing it system-wide: `pnpm runtime set node 24` (pins it in `devEngines`).
</details>

> 👤 **My part:** I run this exact sequence myself; it needs nothing but Node and pnpm.

---

## 🎬 How to demo it

The brief asks for a local prototype ("a hosted site is not required"), so the demo runs on your own machine:

1. 🧪 **Prove it's correct:** `pnpm test` shows all 67 acceptance rows (T1–T6) passing, plus the deliberate T4-02 mutation check.
2. ▶️ **Replay the day:** `pnpm replay:demo` prints the trace: startup high ignored → arm → buy 6 @ 80¢ → stop at 78¢ → partial sell → rebound ignored → duplicate fill ignored → retry sell UNKNOWN → PAUSE.
3. 🖥️ **Show the panel:** `pnpm panel`, then click any row to open its details, filter the audit trace, and switch Light / Dark / System.
4. 🌙 **Midnight rollover:** `pnpm replay:rollover` shows a buy filling 2 before and 4 after midnight: day 1 counts it, the new day opens at D = C = $498.38 (VERIFIED), the remaining 4 debit day 2 without a new slot, and day 2's own buy is counted as its first.
5. 🔁 **Restart safety:** `pnpm replay fixtures/scenarios/representative-day.json --out out/restart --restart-at bk-a-5` saves `state.json` mid-day, rebuilds the engine from it and finishes the day; the snapshot's `recovery` block shows RESUME is required before new entries (any order still open at the restart point would come back UNKNOWN, as T5 tests).
6. 🎥 Optional: record those steps as the two-minute screen recording the brief mentions.

> 👤 **My part:** I run this demo myself in the walkthrough and for the recording, locally, because the brief says a hosted site is not required.

---

## 🧰 Tech stack

| | Library | Version | Why it's here |
|---|---|---|---|
| 🟦 | **TypeScript** | 7.0.2 | strict types (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catch money / quantity mistakes |
| 🛡️ | **zod** | 4.6.7 | validates fixtures, adapter scripts, `state.json` and `snapshot.json` at every I/O boundary |
| 🧪 | **Vitest** (+ coverage-v8) | 5.1.2 | engine, replay and panel tests; `it.fails` for the gate mutation check; coverage |
| ⚡ | **tsx** | 4.23.15 | runs the replay CLI from TypeScript without a build step |
| 🧹 | **Biome** | 2.6.9 | lint + format; also bans network imports / globals in `packages/` and `apps/replay` |
| ⚛️ | **React / React DOM** | 19.3.1 | the required read-only status panel |
| 🟪 | **Vite** (+ plugin-react) | 8.4.0 | dev server and build for the panel |
| 🎨 | **Tailwind CSS** (+ @tailwindcss/vite) | 4.3.5 | styling from the [`DESIGN.md`](DESIGN.md) (option B) tokens, light and dark |
| 🧩 | **radix-ui** | 1.8.1 | accessible Tabs, Progress, Select and Dialog (details sheet) behind the shadcn-style components |
| 🧵 | **clsx, tailwind-merge** | 2.1.1, 3.7.1 | compose class names in the copied-in shadcn-style components |
| ✨ | **lucide-react** | 1.84.0 | icons |
| 🔤 | **@fontsource/geist-sans, geist-mono** | 5.3.0 | local Geist fonts (no font CDN) |
| 🔄 | **TanStack Query** | 5.108.4 | loads `/snapshot.json` once, with loading / error states |
| 📋 | **TanStack Table** | 8.21.3 | sortable / filterable / paginated tables (v8 as specified; v9 changed the API) |
| 🧑‍🔬 | **Testing Library + jsdom** | 16.3.3 / 31.0.1 | panel tests |
| 🟩 | **@types/node** | 24.x | Node typings |

The admission gate is ~20 lines of our own code (a promise-chain mutex), with no mutex library. Money is plain integers.
pnpm's minimum-release-age policy is left on with no exceptions.

> 👤 **My part:** I reviewed every dependency against its stated purpose; nothing here talks to a network at runtime.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  F[📄 fixtures/*.json<br/>trades · books · fills · operator] --> R[▶️ replay CLI<br/>apps/replay]
  R -->|events in time order| S
  subgraph E[packages/engine]
    S[🐚 shell/engine.ts<br/>AdmissionGate · write-ahead save] --> C[🧠 pure core<br/>state, event, config, now → state, commands, audit]
    S <--> ST[(💾 JsonFileStore<br/>tmp → fsync → rename)]
    S --> X[🧪 ScriptedExchange<br/>mock adapter]
    X -->|acks · fills · outcomes| R
  end
  R --> O[📦 out/representative<br/>snapshot · trace · commands · state]
  O -->|snapshot.json| P[🖥️ React panel<br/>read-only]
```

- **🧠 Functional core, imperative shell.** `packages/engine/src/core/**` is pure and synchronous:
  `(state, event, config, now) → { state, commands, audit }`. `shell/engine.ts` is the only code that awaits.
- **🚦 One serial boundary.** Every event runs inside `AdmissionGate`. The core checks capacity and reserves
  synchronously; the shell **saves the reserved state before committing it in memory and before dispatching**
  (write-ahead). Without the gate, two concurrent crossings both pass the quota check: T4-02 proves it.
- **🔁 Restart safety.** `JsonFileStore` writes tmp → fsync → rename and zod-validates on load (fails closed).
  The restore pass (`core/recovery.ts`) turns every open order UNKNOWN, sends one read-only reconcile each,
  never resubmits, and requires an explicit RESUME before new entries.
- **🧾 Idempotency and determinism.** Event ids, per-ticker sequence numbers and fill ids make replays no-ops;
  ids come from persisted counters; the clock is injected; two replays are byte-identical (SHA-256 test).
- **🏷️ Every non-action has one reason code**, audited with the engine's own message; the panel only displays them.
- 🗺️ Editable diagram: [`docs/diagrams/kairos-architecture.drawio`](docs/diagrams/kairos-architecture.drawio). It comes from the plan,
  so two details differ: the restore pass lives in `core/recovery.ts`, and the halt is checked before the mode (A27).

### Event contract adaptations (vs the brief's suggested shapes)
- Every event has a `kind` discriminator; `BOOK` carries `gameId` (per-game exposure without a lookup).
- `ORDER_OUTCOME.cumulativeFilledQty` is required on `TERMINAL`, so fills still in transit keep their reservation.
- Added `VALUATION` (fixture-supplied conservative L), `EXTERNAL_FLOW` (moves C and F together), `TICK` (clock).
- `OPERATOR.action` is PAUSE / STOP / RESUME; the initial mode comes from the seed (cold start: OFF, A18).
- Authoritative types: `packages/contracts/src/types.ts` (copied verbatim); the schemas are compile-time checked against them.

### Modes at a glance

```mermaid
stateDiagram-v2
  direction LR
  LIVE --> EXIT_ONLY: PAUSE / risk halt
  EXIT_ONLY --> LIVE: RESUME (not halted)
  LIVE --> STOPPING: STOP
  EXIT_ONLY --> STOPPING: STOP
  STOPPING --> OFF: no open orders
  note right of EXIT_ONLY: buys blocked,<br/>exits continue
  note right of OFF: no writes at all
```

> 👤 **My part:** the architecture comes from my planning pack; I reviewed the implementation against it, including the write-ahead gate that T4-02 proves.

---

## 🗂️ Project map

```text
kairos-sim/
├── packages/
│   ├── contracts/        📜 authoritative types + config (verbatim) and zod boundary schemas
│   └── engine/
│       ├── src/core/     🧠 pure rules: signal, sizing, admission, ledger, fills, exit, modes, risk, recovery
│       ├── src/shell/    🐚 Engine (the only async code) + AdmissionGate
│       ├── src/adapters/ 🔌 ScriptedExchange, JsonFileStore, MemoryStore, ManualClock
│       └── test/         🧪 t1…t6 acceptance files (one `it` per AC id) + unit tests
├── apps/
│   ├── replay/           ▶️ CLI: fixture → engine → out/<dir>/{snapshot,trace,commands,state}
│   └── panel/            🖥️ React + Vite read-only status panel
├── fixtures/             📄 representative day + rollover day, with their scripted exchange responses
├── out/representative/   📦 committed export (state and action trace)
├── docs/                 📝 notes A & B, AI disclosure, time log, draw.io diagram, screenshots
├── scripts/              🛡️ check-no-network static guard (+ its test)
└── blueprint/            📐 the brief, requirements, acceptance criteria and design options
```

> 👤 **My part:** I reviewed each package and can walk through any module in the walkthrough.

---

## 📈 The representative day

`pnpm replay:demo` replays `fixtures/scenarios/representative-day.json`. The result matches the fixture's `expected` block:

| ⏱️ | Contract | What happens | Engine output |
|---|---|---|---|
| +0.5s | KXA | 85¢ trade at startup | ignored: `STARTUP_HIGH` |
| +1.0s | KXA | 79¢ low | `ARMED` for 60 s |
| +5.0s | KXA | crosses to 80¢ | **BUY 6 @ 80¢ IOC**, reserved 486¢, filled; quota 1 / 100 |
| +12s | KXB | crosses, but the ask is 81¢ | `ASK_ABOVE_CAP` skip + cooldown |
| +30s | KXA | book worth 468¢ < stop 474¢ | `STOP_TRIGGERED` → **SELL 6 @ 76¢**, 2 fill |
| +31s | KXA | rebound to 85¢ | `EXIT_LATCH_HELD`: the stop stays latched |
| +31.5s | KXA | the same fill again | `DUPLICATE_EVENT`, state unchanged |
| +32.2s | KXA | retry **SELL 4 @ 83¢** | outcome UNKNOWN → read-only reconcile |
| +40s | all | operator PAUSE | `EXIT_ONLY`: buys blocked, exits continue |

Final state: cash **$496.68** (= 500.00 − 4.86 + 1.54), reserved $0.00, 4 contracts held, stop reference 79.00¢ (474/6).

> 👤 **My part:** I checked these replayed numbers against the fixture's `expected` block.

---

## 🖥️ The status panel

| Feature | Details |
|---|---|
| 🏷️ Required fields (R-DEL-02) | SIMULATED tag, mode badge, entry-block reasons, cash / reserved / free, filled buys out of 100, held qty, stop reference, exit state |
| 🚨 Alerts | sticky risk halt and "RESUME required after restart", stated plainly |
| 📊 Exposure | total and per-game progress against the caps, contract slots, daily-loss inputs |
| 🔎 Row details | click any row (position, intent, audit entry, command) to open a side sheet with every field, raw JSON and linked rows; links let you jump between them |
| 🧮 Tables | sortable; a pagination bar on every table ("Showing 1–25 of 29", rows per page 10 / 25 / 50, first / previous / page numbers / next / last); audit filters by kind / code / ticker (shadcn-style selects) + free-text search |
| 🌗 Theme | Light / Dark / System, remembered locally |
| 🔒 Read-only by construction | no forms, no write controls; the only request is `GET /snapshot.json`, and a test enforces it |
| 🧷 Contract-checked | the snapshot is zod-validated; an invalid file shows the issue paths instead of data |

> 👤 **My part:** I tested the panel in the browser and asked for the full-width layout, equal card heights, shadcn-style filters, the theme picker and the row details (A31).

---

## 🧪 Testing

- **67 acceptance rows → 67 tests**, one `it('<AC-id> …')` each, in `packages/engine/test/t1…t6-*.test.ts`.
- `assertInvariants(state)` runs after **every** handled event: free cash ≥ 0, quota and slot bounds, one open BUY per contract, held / in-flight quantities in range, exposure caps, D frozen for the day, each fill applied once.
- 🧬 **Mutation check:** T4-02 runs the engine with a no-op gate and is marked `it.fails`; it fails because two orders go out, which proves the gate matters.
- 🎲 **Determinism:** two replays of the same fixture are compared by SHA-256.
- 🌙 **Rollover:** `test/unit/rollover.test.ts` covers Note B's main and cancellation paths, a pre-midnight fill received late, MISSING baselines (no fresh L, UNKNOWN order), re-verification and the halt carrying over; the replay test checks the rollover fixture end to end.
- 💾 **Persistence:** T3-10 / T5-* round-trip a real `state.json` in a temp directory.
- 🖥️ **Panel:** renders the real export, checks read-only rules, the error state, the theme picker and the details sheet.
- 📏 Coverage of `packages/engine/src/core`: **98 % lines, 90 % branches**.

> 👤 **My part:** I required one test per acceptance row and a green gate before every phase, and I reviewed the results.

---

## 🔒 Safety rules enforced in code

| Rule | Enforced by |
|---|---|
| 🚫 No network at runtime in `packages/` and `apps/replay` | Biome `noRestrictedImports` / `noRestrictedGlobals` + `pnpm check:no-network` |
| ⏰ No `Date.now()`, `Math.random()` or timers in the engine | `check:no-network` determinism rules; the clock is injected |
| 💵 Money in integer cents, whole contracts | contracts types + zod `int()` schemas; B(q) compared by cross-multiplication |
| 1️⃣ Exactly one reason code per skip / block | core `reasons.ts`; asserted in the T1–T6 tests |
| 🔁 Never resend after an unknown outcome | restore pass + `SELL_UNKNOWN` / `UNKNOWN_ORDER_ON_CONTRACT` guards |
| 🗝️ No secrets in the repo | `check:no-network` fails on any `.env*` file; `.gitignore` excludes them |

> 👤 **My part:** these are my hard rules from `CLAUDE.md`; the checks below fail the build if one is broken.

---

## 📝 Assumptions
Implemented assumptions: A1–A16 come from my plan, and A17–A32 were proposed during implementation where the spec was silent; I reviewed and accepted each one. Each has a test where it changes behaviour.
Open questions for the owner (Q1–Q9) are in [`blueprint/docs/11-assumptions-and-open-questions.md`](blueprint/docs/11-assumptions-and-open-questions.md); the main ones are in Note A §A.2.

<details>
<summary><b>Show all 32 assumptions</b></summary>

| #   | Assumption | Rationale |
| --- | --- | --- |
| A1  | `now = event.receivedAtMs` during replay; age = `now − executedAtMs` | injected clock, deterministic |
| A2  | Arm window inclusive at `+60000` | brief: "valid crossing exactly at arm expiry" |
| A3  | Cooldown starts at the skip/terminal/close time `now`; a new low must have `executedAtMs ≥ cooldownUntil` | "require a new low after cooldown" |
| A4  | Daily gross buy cap defaults to `100 × perBuyLimit = D` | brief names the constraint but gives no number (Q1) |
| A5  | Entry book = the latest fresh book at admission time; persisted by id | "persist that fresh pre-submission book" |
| A6  | B_entry is fixed once the entry intent closes (no top-ups ⇒ entryQty final) | "B_entry is neither purchase price nor a trailing high" |
| A7  | Count/spend attributed to the UTC day of fill `executedAtMs`; order counted once | rollover note B |
| A8  | Remaining cost/fees after partial sale = `ceil(total × owned / entryQty)` | conservative exposure |
| A9  | Valuation L fresh iff `now − asOfMs ≤ 2000`; stale L ⇒ no halt evaluation, audited | never assume L |
| A10 | STOP: LIVE/EXIT_ONLY → STOPPING; STOPPING → OFF when no open orders; no-op elsewhere | brief defines STOPPING permissions only |
| A11 | RESUME: clears recovery gate; EXIT_ONLY → LIVE only if not halted; no-op otherwise | halt is sticky |
| A12 | Restart always sets `resumeRequired = true` | "explicit simulated resume before new entries after recovery" |
| A13 | DEMO emits no PRODUCTION writes; demo-ledger trading itself is **not implemented** (disclosed) | out of scope |
| A14 | Over-fill (fill qty would exceed planned/owned) is rejected `INVALID_EVENT` and audited, never applied | safety |
| A15 | Sell IOC qty = owned − in-flight; only one sell intent in flight per position | prevents overselling |
| A16 | `seenEventIds` bounded ring of 10 000; seq checks make older replays fail anyway | memory bound |
| A17 | A replayed fill is audited `kind: FILL_DUPLICATE`, `code: DUPLICATE_EVENT` (types.ts has `FILL_DUPLICATE` only as an `AuditKind`, not a code; `design/sample-snapshot.json` uses it as a code) | keeps types.ts verbatim; "every skip/block carries exactly one ReasonCode" |
| A18 | Cold start with no seed and no saved state: mode `OFF`, day baseline from config but `status: MISSING` | safest default; no writes, no entries until a verified baseline exists |
| A19 | A rejected ack (`accepted: false`) is a confirmed zero-fill (release, slot freed, cooldown); a `submit()` that throws marks the intent `UNKNOWN` + read-only reconcile, never resent | cannot know whether a failed submit reached the venue |
| A20 | Fills that contradict the intent (unknown order, side mismatch, over-fill vs planned/reported qty, price through the IOC limit, sell > owned) and TERMINAL with `cumulative < verified` are rejected `INVALID_EVENT` and leave everything reserved | extends A14; keeping capacity encumbered is the safe side |
| A21 | Every admission failure after a consumed crossing is audited `SKIP <code>` and starts the 60 s cooldown (incl. mode/halt/recovery blocks) | 05 §5.2 "any guard fails → SKIP, cooldown" |
| A22 | A trade rejected by hygiene is not "observed": it changes no state (T1-10). So in T1-09 the first ACCEPTED trade is the 80¢ one and is audited `STARTUP_HIGH` (the specific not-armed reason) rather than the AC table's generic `NOT_ARMED`; behaviour (no arm, no order) is identical | one reason code per non-action; no special case for stale history |
| A23 | "Latched" means `exit.latchedAtMs !== null`. After the trigger the position moves through latched sub-states (`LATCHED` → `SELL_PENDING` / `BLOCKED_NO_BIDS` / `RETRY_WAIT` / `SELL_UNKNOWN`); none of them ever clears the latch. T3-02's "→ LATCHED" is asserted as `latchedAtMs` set with the IOC sell in flight (`SELL_PENDING`) | 05 §5.4 draws `LATCHED → SELL_PENDING` on dispatch |
| A24 | A stale book leaves the exit state unchanged (T3-07 expects `WATCHING`) and is audited `EXIT_BOOK_STALE`; `BLOCKED_STALE_BOOK` is never entered. A TICK retries a due `RETRY_WAIT` only against a latest book that is still fresh | never treat a stale book as a mark or a zero |
| A25 | While a contract has an open intent or position its signal stays `CONSUMED`; a high trade there is audited with the contract-level reason (`UNKNOWN_ORDER_ON_CONTRACT` first, else `ACTIVE_INTENT_OR_POSITION`, kind `BLOCK`) instead of `SIGNAL_CONSUMED`. No order either way | 05 §5.1 "while an intent/position exists, crossings are audited ACTIVE_INTENT_OR_POSITION"; T5-03 |
| A26 | Restore pass: only `PENDING_SUBMIT` / `SUBMITTED` / `UNKNOWN` become `UNKNOWN` (+ one read-only reconcile each); `TERMINAL_AWAITING_FILLS` is kept (the venue already said terminal). `Engine.load` with no saved state, or an invalid / corrupt `state.json`, throws (fail closed); a leftover `.tmp` is ignored | never resend, never start from a guess |
| A27 | Admission checks `RISK_HALTED` before `MODE_BLOCKS_BUY`: a halt always leaves the engine in a non-buying mode, so the mode check would otherwise mask the more specific reason (T6-10) | one, most specific, reason code |
| A28 | STOP cancels ALL open orders (buys and sells, §3.4 "all existing"; Q5 still open for the owner). Cancels are requests: intents and reservations stay until the venue outcome. STOPPING → OFF is checked after STOP, fills, outcomes and TICKs (not on a valuation) | safest reading; T6-05, T6-12 |
| A29 | The loss is re-evaluated after VALUATION, FILL and EXTERNAL_FLOW against the current (fresh) L. `LOSS_EVALUATED` is always audited for VALUATION; after a fill/flow only when it halts. A halt in LIVE also cancels pending buys (R-MOD-02) | trace explains every halt without flooding it |
| A30 | The panel zod-validates `/snapshot.json` and renders nothing from an invalid file (it shows the issue paths instead). It is checked against the real replay export (`apps/panel/public/snapshot.json`); `design/sample-snapshot.json` is correctly rejected because of the A17 code deviation, and a test pins that error state. TanStack Table is pinned to v8 (the version 07-tech-stack names; v9 changed the API) | the UI never displays data the contract does not allow |
| A31 | Panel UI-only controls beyond sort/filter/tabs: a Light / Dark / System theme picker (the spec allows a theme toggle; the choice is kept in `localStorage`) and a details sheet that opens when you click any row (positions, intents, audit, commands). The sheet shows the row's exported fields, its raw JSON and the rows linked by ticker, order, intent or event id; it only cross-references ids, never re-derives engine decisions. No login: the panel is a local, static, read-only page with no server or credentials to protect, and adding one would contradict the "no credentials / no HTTP server" rules | the UI still cannot write and still fetches only `/snapshot.json` |
| A32 | UTC-midnight rollover (06 §6.7) runs before the first event received on a new UTC day (a TICK is enough): new D = C (reservations never debit C), E0 = C + L, F = 0, day counters reset. The day is VERIFIED only with a fresh L (≤ 2000 ms) and no UNKNOWN order; otherwise it is MISSING for the whole day (entries blocked with `MISSING_DAY_BASELINE`, exits continue, E0 kept as the best estimate C + last L) and is re-verified at the next midnight (no operator override). Each buy fill counts and debits on the UTC day it executed; a fill executed before midnight but received after the rollover changes C only and is audited with `attributedUtcDate` (Q3). Reservations, intents, latches and the sticky halt carry over. Audited as kind `RECOVERY`, code `DAY_ROLLOVER` (types.ts has the code but no day-specific kind) | never guess a baseline; one count per order |

</details>

> 👤 **My part:** I reviewed all 32 assumptions and the open questions, and I can defend each choice.

---

## ✅ Checklist (T1–T6)
All 67 acceptance rows are executable tests, one `it` per AC id; `assertInvariants` runs after every event.

| AC | Status | Test | Notes |
|---|---|---|---|
| T1-01 … T1-15 | ✅ 15/15 | `packages/engine/test/t1-signal.test.ts` | T1-09 reports `STARTUP_HIGH` (the specific not-armed code) where the table says `NOT_ARMED`: A22 |
| T2-01 … T2-08 | ✅ 8/8 | `t2-sizing.test.ts` | |
| T3-01 … T3-11 | ✅ 11/11 | `t3-exit.test.ts` | T3-02's "LATCHED" asserted as latch set + sell in flight (`SELL_PENDING`): A23; T3-10 round-trips a real JSON file |
| T4-01 … T4-12 | ✅ 12/12 | `t4-quota-concurrency.test.ts` | **T4-02 is `it.fails` by design** (no-op gate ⇒ 2 orders; verified that it fails for that reason) |
| T5-01 … T5-09 | ✅ 9/9 | `t5-unknown-restart.test.ts` | real `JsonFileStore` in a temp dir; T5-03 reports `UNKNOWN_ORDER_ON_CONTRACT` via A25 |
| T6-01 … T6-12 | ✅ 12/12 | `t6-modes-halt.test.ts` | |
| Replay export + determinism | ✅ | `apps/replay/test/cli.test.ts` | matches the fixture's `expected` block; identical SHA-256 across runs; `--restart-at` |
| Panel (R-DEL-02) | ✅ | `apps/panel/src/App.test.tsx` | required fields, read-only checks, invalid-snapshot state, theme picker, row detail sheet (A31), pagination |
| Rollover (optional) | ✅ implemented | `packages/engine/test/unit/rollover.test.ts`, `apps/replay/test/cli.test.ts` | `core/day.ts` (A32); written trace in Note B; `pnpm replay:rollover` |
| DEMO ledger trading | ❌ not implemented | n/a | DEMO never emits production writes (T6-04, A13); a second DEMO cash/position ledger would need a new field in the authoritative `EngineState` (types.ts), which is copied verbatim |

Totals: **251 passed, 1 expected failure (T4-02)**.

**Runtime check:** the final version was cloned fresh from the repository and every command above was run on
**Node 24.23.0** (pnpm-managed runtime): install from the lockfile, typecheck, lint, tests, no-network check, both
replays, the panel build and the panel dev server. All green, and the exported trace is byte-identical to the
committed one and to a run on **Node 22.23.5**.

> 👤 **My part:** I decided to implement the optional rollover and to keep the DEMO ledger as a disclosed omission rather than change the authoritative contract.

---

## ⏱️ Time spent
Phase by phase in [`docs/TIME-LOG.md`](docs/TIME-LOG.md).

| Part | Time |
|---|---|
| Directed build P0–P8 (AI-assisted) | about 1 h of phase work (1 h 40 min wall clock with pauses) |
| Panel fixes, README and GitHub setup | about 40 min |
| UTC-midnight rollover | about 22 min |
| 👤 My review of all code, tests, assumptions and docs | about 1 h |
| **Total** | **about 3 h** of work (about 3 h 40 min wall clock), inside the brief's 4 h target |

> 👤 **My part:** the review hour is my own; the rest is AI-assisted build time that I directed and accepted phase by phase.

---

## ⚠️ Known limitations
- **Not implemented:** DEMO-ledger trading (see the checklist); an operator override for a `MISSING` day baseline.
- **Rollover is event-driven:** a new day starts with the first event received after midnight (a TICK is enough), and a
  `MISSING` day is re-verified only at the next midnight (A32).
- **Mock only:** fills, fees and outcomes come from a scripted adapter; L is fixture-supplied; cancels are
  requests whose result only arrives as an `ORDER_OUTCOME`. Everything listed in Note B §B.5 is unproven.
- **Single process:** the gate is in-process; there is no lease or fencing for a second worker.
- **Restart:** the replay keeps the same scripted adapter across `--restart-at` (the venue survives, the engine
  does not); open orders are reconciled only by later fixture / scripted events, not by querying a venue.
- **Bounded memory:** `seenEventIds` keeps the last 10 000 ids (A16); older replays are still rejected by seq.
- **Panel:** reads one exported file; no live updates. `blueprint/design/sample-snapshot.json` is rejected by
  the panel's zod check because of the A17 code deviation (A30).
- **Runtime:** verified on Linux only (Node 24.23.0 and 22.23.5); macOS / Windows not tried (the JSON store's directory fsync is best-effort
  on platforms that cannot open a directory).

> 👤 **My part:** I chose to disclose these openly rather than over-claim; each is a deliberate scope decision.

---

## 📦 Deliverables
- 📦 Representative trace: `out/representative/` (`snapshot.json`, `trace.jsonl`, `commands.json`, `state.json`),
  reproduced by `pnpm replay:demo`
- 📝 Notes (≤ 2 pages combined): [`docs/notes/A-requirement-review.md`](docs/notes/A-requirement-review.md)
  (reviews the brief's own numbers: no separate Scenario 1 background PDF was supplied) and
  [`docs/notes/B-rollover-and-production-readiness.md`](docs/notes/B-rollover-and-production-readiness.md)
- 🤖 AI and library disclosure: [`docs/AI-DISCLOSURE.md`](docs/AI-DISCLOSURE.md)
- 🎨 UI design: [`DESIGN.md`](DESIGN.md) (option B); planning pack and brief: [`blueprint/`](blueprint/)
- 🗺️ Architecture diagram: [`docs/diagrams/kairos-architecture.drawio`](docs/diagrams/kairos-architecture.drawio)

> 👤 **My part:** Notes A and B are mine; the AI drafted the text and re-derived the arithmetic, and I checked the numbers.
