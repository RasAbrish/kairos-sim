# Kairos · Safe Trading Simulation (Scenario 1 prototype)

> Local, deterministic prototype. **Not** connected to any exchange; no credentials, no network at runtime.
> "LIVE" is only a simulated mode name. **Not production-ready**: see Known limitations and Note B §B.5.

## Runtime & versions
- **Node.js 24 LTS** (`.nvmrc`; the spec's runtime). `engines` allows ≥ 22.12. The full gate (typecheck, lint,
  235 tests, no-network check, `replay:demo`, `panel:build`) passes on **Node 24.23.0** and **Node 22.23.5**, and the
  exported `snapshot.json` / `trace.jsonl` are byte-identical on both. **pnpm 12.16.1** (`packageManager` field).
  To run on Node 24 without installing it system-wide: `pnpm runtime set node 24` (pins it in `devEngines`).
- Install needs the npm registry once; nothing else touches the network. pnpm's minimum-release-age policy is
  left on (no exceptions); only `esbuild` may run an install script (`pnpm-workspace.yaml`).

| Library | Version | Purpose |
|---|---|---|
| TypeScript | 7.0.2 | strict types (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catch money/qty mistakes |
| zod | 4.6.7 | validates fixtures, adapter scripts, `state.json` and `snapshot.json` at every I/O boundary |
| Vitest (+ coverage-v8) | 5.1.2 | engine, replay and panel tests; `it.fails` for the gate mutation check; coverage |
| tsx | 4.23.15 | runs the replay CLI from TypeScript without a build step |
| Biome | 2.6.9 | lint + format; also bans network imports/globals in `packages/` and `apps/replay` |
| React / React DOM | 19.3.1 | the required read-only status panel |
| Vite (+ plugin-react) | 8.4.0 | dev server and build for the panel |
| Tailwind CSS (+ @tailwindcss/vite) | 4.3.5 | styling from the DESIGN.md (option B) tokens |
| radix-ui | 1.8.1 | accessible Tabs and Progress primitives behind the shadcn-style components |
| clsx, tailwind-merge | 2.1.1, 3.7.1 | compose class names in the copied-in shadcn-style components |
| lucide-react | 1.84.0 | icons |
| @fontsource/geist-sans, geist-mono | 5.3.0 | local Geist fonts (no font CDN) |
| TanStack Query | 5.108.4 | loads `/snapshot.json` once, with loading / error states |
| TanStack Table | 8.21.3 | sortable / filterable / paginated positions, intents, audit and command tables (v8 as specified; v9 changed the API) |
| Testing Library + jsdom | 16.3.3 / 31.0.1 | panel smoke tests |
| `@types/node` | 24.x | Node typings |

The admission gate is ~20 lines of own code (promise-chain mutex); no mutex library. Money is plain integers.

## Commands
```bash
pnpm install
pnpm test               # T1–T6 + unit + replay + panel smoke tests (no network, no credentials)
pnpm typecheck
pnpm lint
pnpm check:no-network   # static guard: no network modules/globals, no Date.now/Math.random/timers in the engine, no .env
pnpm replay:demo        # writes out/representative/* and copies snapshot.json to the panel
pnpm replay fixtures/scenarios/representative-day.json --out out/rep [--save-state] [--restart-at bk-a-5]
pnpm panel              # http://localhost:5173, read-only
pnpm panel:build
```
Replay exit codes: `0` ok · `1` invalid fixture (zod issues printed) · `2` invariant violation.

## Design summary
- **Functional core, imperative shell.** `packages/engine/src/core/**` is pure and synchronous
  `(state, event, config, now) → { state, commands, audit }`; `shell/engine.ts` is the only code that awaits.
- **One serial boundary.** Every event runs inside `AdmissionGate`. The core checks capacity and reserves
  synchronously; the shell **persists the reserved state before committing it in memory and before dispatching**
  (write-ahead). Without the gate two concurrent crossings pass the quota check: T4-02 proves it.
- **Restart safety.** `JsonFileStore` writes tmp → fsync → rename and zod-validates on load (fails closed).
  The restore pass (`core/recovery.ts`) turns every open order UNKNOWN, sends one read-only reconcile each,
  never resubmits, and requires an explicit RESUME before new entries.
- **Idempotency and determinism.** Event ids, per-ticker sequence numbers and fill ids make replays no-ops;
  ids come from persisted counters; the clock is injected; two replays are byte-identical (SHA-256 test).
- **Every non-action has one reason code**, audited with the engine's own message; the panel only displays them.
- Diagram: [`docs/diagrams/kairos-architecture.drawio`](docs/diagrams/kairos-architecture.drawio) (editable;
  from the plan, so two details differ: the restore pass lives in `core/recovery.ts`, and the halt is checked before the mode, A27).

## Event contract adaptations (vs the brief's suggested shapes)
- Every event has a `kind` discriminator; `BOOK` carries `gameId` (per-game exposure without a lookup).
- `ORDER_OUTCOME.cumulativeFilledQty` is required on `TERMINAL`, so fills still in transit keep their reservation.
- Added `VALUATION` (fixture-supplied conservative L), `EXTERNAL_FLOW` (moves C and F together), `TICK` (clock).
- `OPERATOR.action` is PAUSE / STOP / RESUME; the initial mode comes from the seed (cold start: OFF, A18).
- Authoritative types: `packages/contracts/src/types.ts` (copied verbatim); schemas are compile-time checked against them.

## Assumptions
Implemented assumptions (A1–A16 from the plan; A17–A30 added during implementation, each with a test where it changes behaviour):

| #   | Assumption                                                                                                | Rationale                                                     |
| --- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A1  | `now = event.receivedAtMs` during replay; age = `now − executedAtMs`                                      | injected clock, deterministic                                 |
| A2  | Arm window inclusive at `+60000`                                                                          | brief: "valid crossing exactly at arm expiry"                 |
| A3  | Cooldown starts at the skip/terminal/close time `now`; a new low must have `executedAtMs ≥ cooldownUntil` | "require a new low after cooldown"                            |
| A4  | Daily gross buy cap defaults to `100 × perBuyLimit = D`                                                   | brief names the constraint but gives no number (Q1)           |
| A5  | Entry book = the latest fresh book at admission time; persisted by id                                     | "persist that fresh pre-submission book"                      |
| A6  | B_entry is fixed once the entry intent closes (no top-ups ⇒ entryQty final)                               | "B_entry is neither purchase price nor a trailing high"       |
| A7  | Count/spend attributed to the UTC day of fill `executedAtMs`; order counted once                          | rollover note B                                               |
| A8  | Remaining cost/fees after partial sale = `ceil(total × owned / entryQty)`                                 | conservative exposure                                         |
| A9  | Valuation L fresh iff `now − asOfMs ≤ 2000`; stale L ⇒ no halt evaluation, audited                        | never assume L                                                |
| A10 | STOP: LIVE/EXIT_ONLY → STOPPING; STOPPING → OFF when no open orders; no-op elsewhere                      | brief defines STOPPING permissions only                       |
| A11 | RESUME: clears recovery gate; EXIT_ONLY → LIVE only if not halted; no-op otherwise                        | halt is sticky                                                |
| A12 | Restart always sets `resumeRequired = true`                                                               | "explicit simulated resume before new entries after recovery" |
| A13 | DEMO emits no PRODUCTION writes; demo-ledger trading itself is **not implemented** (disclosed)            | out of scope                                                  |
| A14 | Over-fill (fill qty would exceed planned/owned) is rejected `INVALID_EVENT` and audited, never applied    | safety                                                        |
| A15 | Sell IOC qty = owned − in-flight; only one sell intent in flight per position                             | prevents overselling                                          |
| A16 | `seenEventIds` bounded ring of 10 000; seq checks make older replays fail anyway                          | memory bound                                                  |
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

Open questions for the owner (Q1–Q9): [`blueprint/docs/11-assumptions-and-open-questions.md`](blueprint/docs/11-assumptions-and-open-questions.md); the main ones are in Note A §A.2.

## Checklist (T1–T6)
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
| Panel (R-DEL-02) | ✅ | `apps/panel/src/App.test.tsx` | required fields, read-only checks, invalid-snapshot state |
| Rollover (optional) | ❌ not implemented | n/a | written trace in Note B; fills are counted on the current baseline day |
| DEMO ledger trading | ❌ not implemented | n/a | DEMO only proves "no production writes" (A13) |

Totals: **235 passed, 1 expected failure (T4-02)**. Coverage of `packages/engine/src/core`: 98 % lines, 90 % branches.

## Time spent
Phase-by-phase in [`docs/TIME-LOG.md`](docs/TIME-LOG.md). Agent working time across P0–P8 is about one hour
(sum of phase rows); wall-clock from first read to final commit was about 1 h 40 min, including pauses between
phases. **TODO (candidate):** add your own review / walkthrough-preparation time.

## Known limitations
- **Not implemented:** UTC-midnight rollover (new D / E0, per-day attribution across midnight: Note B); DEMO-ledger
  trading; day baseline verification beyond the `status` flag (a `MISSING` baseline blocks entries).
- **Mock only:** fills, fees and outcomes come from a scripted adapter; L is fixture-supplied; cancels are
  requests whose result only arrives as an `ORDER_OUTCOME`. Everything listed in Note B §B.5 is unproven.
- **Single process:** the gate is in-process; no lease or fencing for a second worker.
- **Restart:** the replay keeps the same scripted adapter across `--restart-at` (the venue survives, the engine
  does not); open orders are reconciled only by later fixture/scripted events, not by querying a venue.
- **Bounded memory:** `seenEventIds` keeps the last 10 000 ids (A16); older replays are still rejected by seq.
- **Panel:** reads one exported file; no live updates. `blueprint/design/sample-snapshot.json` is rejected by
  the panel's zod check because of the A17 code deviation (A30).
- **Runtime:** verified on Node 24.23.0 and 22.23.5 on Linux only; macOS / Windows not tried (the JSON store's
  directory fsync is best-effort on platforms that cannot open a directory).

## Deliverables
- Representative trace: `out/representative/` (`snapshot.json`, `trace.jsonl`, `commands.json`, `state.json`),
  reproduced by `pnpm replay:demo`
- Notes (≤ 2 pages combined): [`docs/notes/A-requirement-review.md`](docs/notes/A-requirement-review.md)
  (reviews the brief's own numbers: no separate Scenario 1 background PDF was supplied), [`docs/notes/B-rollover-and-production-readiness.md`](docs/notes/B-rollover-and-production-readiness.md)
- AI and library disclosure: [`docs/AI-DISCLOSURE.md`](docs/AI-DISCLOSURE.md)
- UI design: [`DESIGN.md`](DESIGN.md) (option B); planning pack and brief: [`blueprint/`](blueprint/)
