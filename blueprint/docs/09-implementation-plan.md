# 09 · Implementation Plan (phased, timeboxed)

Each phase ends **green** (tests + typecheck) before the next starts. Commit at the end of each phase
with message `phase N: <summary>`. Track real elapsed time in `docs/TIME-LOG.md` (required by brief).

| Phase | Budget | Output | Exit criteria |
|---|---|---|---|
| P0 Scaffold | 15 min | pnpm workspace, tsconfig, biome, vitest, contracts package (types + zod), no-network check | `pnpm typecheck && pnpm test` (empty) pass |
| P1 Pure core: book + sizing + hygiene + signal | 45 min | `core/book.ts`, `sizing.ts`, `hygiene.ts`, `signal.ts` + unit tests | unit tests green |
| P2 Ledger + admission + gate + adapter | 45 min | `ledger.ts`, `admission.ts`, `admission-gate.ts`, `scripted-exchange.ts`, `engine.ts` (TRADE/BOOK/FILL/OUTCOME) | **T1, T2, T4** green |
| P3 Exit | 30 min | `exit.ts` + engine wiring | **T3** green (except save/load row) |
| P4 Persistence + recovery | 30 min | `json-file-store.ts`, `Engine.load`, restore pass, RECONCILE | **T3-10, T5** green |
| P5 Modes + risk | 30 min | `modes.ts`, `risk.ts`, operator/valuation/flow events | **T6** green; all T1–T6 green |
| P6 Replay + export | 20 min | `apps/replay`, fixtures/scenarios/representative-day.json, `out/representative/` | `pnpm replay:demo` writes zod-valid snapshot; determinism test green |
| P7 Panel | 30 min | `apps/panel` per `10-ui-panel-spec.md` + chosen `DESIGN.md` | `pnpm panel:build` passes; smoke test green |
| P8 Docs | 30 min | README, notes A & B, AI disclosure, checklist, limitations | Submission checklist complete |
| **Total** | **≈ 4 h 35** | | Hard stop 6 h |

> If P1–P5 overrun, cut P7 to a single Card list without TanStack Table (5 pts only) — never cut tests.

## Representative scenario (`fixtures/scenarios/representative-day.json`) must show
1. Startup-high trade ignored (STARTUP_HIGH)
2. Ticker A: arm → cross → BUY 6 @80 → fill 6 → stop WATCHING
3. Ticker B: arm → cross with 81¢ ask → SKIP ASK_ABOVE_CAP → cooldown
4. Ticker A: 78¢ book → LATCHED → SELL 6 @76 → partial 2 → TERMINAL → 85¢ rebound (latch held) → retry SELL 4 @83 → UNKNOWN
5. Duplicate fill replay (FILL_DUPLICATE)
6. Operator PAUSE → EXIT_ONLY (entry-block reason MODE_BLOCKS_BUY)
7. Final snapshot: EXIT_ONLY, filled buys 1/100, held 4, stop ref 79¢, exit SELL_UNKNOWN, reasons listed
