# 00 · Scope, Boundaries & Scoring Alignment

## What we are building
A **local, deterministic prototype** of a safe trading-strategy engine (Kairos Scenario 1):

1. **Engine** (TypeScript, pure core) — event-driven strategy + ledger + risk + modes.
2. **Scripted mock exchange adapter** — scripted fills / partial / zero-fill / UNKNOWN.
3. **JSON persistence** — atomic save/load of durable state.
4. **Admission boundary** — a serial lock that actually protects concurrent async requests.
5. **Replay runner (CLI)** — runs fixture streams, exports `snapshot.json` + command/audit trace.
6. **React/Vite read-only panel** — loads the exported snapshot. No control buttons.
7. **Executable tests** T1–T6 + written notes A & B + README + AI disclosure.

## Hard boundaries (non-negotiable — violating any of these can block progression)
| ❌ Never | Why |
|---|---|
| Real or exchange-demo trading, API keys, account connection | Brief §1 "Strict boundaries" |
| Any network call at runtime (tests, replay, UI) | Local fixtures only |
| HTTP server, database, migrations, email, ML, backtest | Not requested |
| A production exchange connector (even a stub named "kalshi") | Explicitly forbidden |
| Control buttons in the UI | Panel is read-only |
| Claiming "production-ready" | Honest limitations score better |
| `Math.random()`, `Date.now()`, `setTimeout` sleeps inside engine | Injected clock, deterministic IDs |
| Floats for money | Integer cents only |

"LIVE" is only a **simulated mode name**.

## Timebox
- Target 4 h, hard stop 6 h (setup + tests + docs). **Report actual time.**
- Priority order: **engine + tests → persistence/recovery → replay export → notes/README → UI**.
- If over time: submit what works, list the exact failing/omitted cases per T-group.

## Scoring map → where effort goes
| Area | Pts | Where in this blueprint |
|---|---|---|
| Strategy/execution correctness | 25 | `05-flows`, `06-ledger-math`, AC T1, T3 |
| Ledger/risk integrity | 20 | `06-ledger-math`, AC T2, T4, T6 |
| Recovery/concurrency/modes | 20 | `03-architecture` (admission gate, store), AC T4, T5, T6 |
| Code quality/tests | 20 | `08-test-plan`, CLAUDE.md conventions |
| React/Vite panel | **5** | `10-ui-panel-spec`, `design/` — keep it small |
| Requirement review, notes, handoff | 10 | `docs/notes/*`, README template |

> The UI is worth 5 points. shadcn/ui + TanStack Table/Query are used because they make a
> clean read-only panel cheap, **not** to add features. One page, no routing, no controls.
