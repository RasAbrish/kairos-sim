# Kairos · Safe Trading Simulation (Scenario 1 prototype)

> Local, deterministic prototype. **Not** connected to any exchange. "LIVE" is a simulated mode name.
> Not production-ready (see Limitations).

## Runtime & versions
- Node.js `<exact, e.g. 24.x.y>` (see `.nvmrc`), pnpm `<x.y.z>`
- Key libraries and why they're used: TypeScript (types), Vitest (tests), zod (validates fixtures, state and snapshot at I/O),
  tsx (runs the CLI), Biome (lint/format), React + Vite (required panel), Tailwind + shadcn/ui (panel styling),
  TanStack Query (loads the snapshot), TanStack Table (audit/positions tables)

## Commands
```bash
pnpm install
pnpm test               # all T1–T6 groups + unit + replay + panel smoke (no network, no credentials)
pnpm replay:demo        # writes out/representative/* and copies snapshot.json to the panel
pnpm replay fixtures/scenarios/<file>.json --out out/<name> [--restart-at <eventId>]
pnpm panel              # http://localhost:5173, read-only
```

## Design summary
<5–8 lines: pure core + shell, serial admission gate, write-ahead JSON store, idempotent fills, reason codes.
Link docs/diagrams/kairos-architecture.drawio>

## Event contract adaptations
<copy from blueprint/docs/04-contracts.md §4.2>

## Assumptions
<copy the table from blueprint/docs/11-assumptions-and-open-questions.md and edit it>

## Checklist (T1–T6)
| AC | Status | Test | Notes |
|---|---|---|---|
| T1-01 … T1-15 | ✅/⚠/❌ | `t1-signal.test.ts` | |
| T2-01 … T2-08 | | | |
| T3-01 … T3-11 | | | |
| T4-01 … T4-12 | | | |
| T5-01 … T5-09 | | | |
| T6-01 … T6-12 | | | |
| Rollover (optional) | ❌ not implemented | n/a | written trace in Note B |
| DEMO ledger trading | ❌ not implemented | n/a | DEMO only proves "no production writes" |

## Time spent
<actual total, per phase from docs/TIME-LOG.md>

## Known limitations
<exact omitted or failing cases plus what the mock doesn't prove (link Note B §B.6)>

## Deliverables
- Representative trace: `out/representative/` (snapshot.json, trace.jsonl, commands.json)
- Notes: `docs/notes/A-requirement-review.md`, `docs/notes/B-rollover-and-production-readiness.md`
- AI and library disclosure: `docs/AI-DISCLOSURE.md`
