# Paste into Claude Code (one phase per message)

Start Claude Code at the root of this folder (where `CLAUDE.md` is). Use plan mode for P0 so you can
approve the scaffold first. After each phase, check the diff and the test output before sending the next
prompt. Or use the slash command: `/phase P2`.

---

### Kickoff + P0
```
Read CLAUDE.md, then every file it lists in blueprint/docs (00–11) and blueprint/contracts.
Summarize in 10 bullets the rules you consider most likely to be implemented wrongly, then do Phase P0
from blueprint/docs/09-implementation-plan.md: pnpm workspace, tsconfig.base, biome, vitest, packages/contracts
(copy types.ts and config.ts verbatim, then add zod schemas in schemas.ts), scripts/check-no-network.mjs,
docs/TIME-LOG.md from the template. Run pnpm typecheck && pnpm test. Don't start P1.
```

### P1
```
Do Phase P1: core/book.ts, core/sizing.ts, core/hygiene.ts, core/signal.ts with unit tests.
Use the worked examples in blueprint/docs/06-ledger-and-risk-math.md as unit-test vectors.
Pure functions only. Stop when green.
```

### P2
```
Do Phase P2: core/ledger.ts, core/admission.ts, shell/admission-gate.ts, adapters/scripted-exchange.ts (with deferSubmit),
adapters/manual-clock.ts, a MemoryStore, shell/engine.ts handling TRADE/BOOK/FILL/ORDER_OUTCOME, plus the test helpers
from blueprint/docs/08-test-plan.md (including assertInvariants). Then implement every AC in T1, T2 and T4 from
blueprint/docs/02-acceptance-criteria.md as separate it() blocks named with the AC id. T4-02 must use a NoopGate
and be it.fails. Stop when green.
```

### P3
```
Do Phase P3: core/exit.ts plus engine wiring, following §5.4. Implement T3-01..T3-09 and T3-11. Stop when green.
```

### P4
```
Do Phase P4: adapters/json-file-store.ts (atomic tmp+rename, zod validate), Engine.load with the restore pass
(open intents → UNKNOWN, RECONCILE_ORDER, resumeRequired), write-ahead save inside the gate.
Implement T3-10 and all of T5. Stop when green.
```

### P5
```
Do Phase P5: core/modes.ts (the permission matrix in 03-architecture §3.4 is the single source of truth),
core/risk.ts, plus OPERATOR/VALUATION/EXTERNAL_FLOW/TICK handling. Implement all of T6.
Then run the whole suite and print a table of AC id → pass/fail.
```

### P6
```
Do Phase P6: apps/replay (cli.ts, runner.ts, export.ts) per blueprint/docs/04-contracts.md §4.5–4.6.
Copy blueprint/fixtures-spec/* to fixtures/. Add apps/replay/test/cli.test.ts asserting the scenario's
"expected" block and a determinism test (two runs give the same SHA-256). Run pnpm replay:demo and commit out/representative/.
```

### P7
```
Do Phase P7. Read blueprint/design/CHOSEN.md (line 1 = A/B/C), copy that option's DESIGN.md to the repo root,
then build apps/panel per blueprint/docs/10-ui-panel-spec.md: React + Vite + Tailwind v4 + shadcn/ui
(card, badge, alert, progress, table, tabs, skeleton) + TanStack Query (load /snapshot.json, zod parse) +
TanStack Table (positions, intents, audit with kind/code/ticker filters, commands). blueprint/design/preview/index.html
is the visual reference. Read-only: no mutating controls. Add one smoke test. pnpm panel:build must pass.
```

### P8
```
Do Phase P8. Write README.md from blueprint/templates/SUBMISSION-README.md using real test results
(run pnpm test and fill the checklist honestly; list exact failing or omitted cases). Copy and finish
docs/notes/A (leave clear TODOs where it needs the source Scenario 1 PDF, which isn't in the repo) and docs/notes/B
(re-verify every number). Fill docs/AI-DISCLOSURE.md from the template. Copy the draw.io diagram to docs/diagrams/.
Go through blueprint/SUBMISSION-CHECKLIST.md and report anything unticked.
```
