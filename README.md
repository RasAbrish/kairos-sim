# Kairos Sim: Claude Code handoff pack

A complete spec for the **Kairos Part-time Developer Assessment (Scenario 1)**, ready for Claude Code to
implement. Nothing here is implementation code; the contracts in `blueprint/contracts/` are the only TypeScript.

## Steps
1. **Pick the UI.** Open `blueprint/design/preview/index.html` in a browser, compare options A/B/C across the
   three states, then write your choice on line 1 of `blueprint/design/CHOSEN.md` (default **B**).
2. **Start the repo.** Unzip into an empty folder, then `git init`, then open Claude Code in that folder. `CLAUDE.md` loads automatically.
3. **Build phase by phase.** Paste the prompts in `prompts/00-KICKOFF.md` one at a time, or run `/phase P0` … `/phase P8`.
   Run `/verify` at any point for a read-only safety and acceptance report.
4. **Own it.** Before submitting, re-derive the numbers in Note B and the ACs, write Note A from the source
   Scenario 1 PDF, fill the time log, and be honest in the AI disclosure. The brief includes a 30-minute walkthrough.

## Contents
```
CLAUDE.md                         agent rules, conventions, commands, workflow
.claude/commands/phase.md         /phase P0..P8
.claude/commands/verify.md        /verify (read-only report)
prompts/00-KICKOFF.md             copy-paste prompts per phase
blueprint/
  source/                         the assessment brief PDF
  docs/
    00-scope.md                   boundaries, timebox, scoring → effort map
    01-requirements.md            requirement register R-EVT/SIG/ENT/EXT/LED/MOD/REC/DEL
    02-acceptance-criteria.md     T1–T6 as 67 Given/When/Then rows with exact numbers
    03-architecture.md            hexagonal design, repo layout, pipeline, admission gate, persistence, mode matrix
    04-contracts.md               engine API, events, commands, adapter script, fixture, CLI, export contracts
    05-flows-and-state-machines.md  Mermaid: signal, entry sequence, fill reconciliation, exit, modes, restart, halt
    06-ledger-and-risk-math.md    formulas + worked examples (sizing, reservations, exposure, loss)
    07-tech-stack.md              stack + why for each library
    08-test-plan.md               layers, harness helpers, concurrency recipe
    09-implementation-plan.md     phases P0–P8 with budgets & exit criteria (~4.5 h)
    10-ui-panel-spec.md           read-only panel layout, field→snapshot mapping, component tree
    11-assumptions-and-open-questions.md
    notes/A-requirement-review.md        template + checklist (needs source Scenario 1 PDF)
    notes/B-rollover-and-production-readiness.md   drafted trace (verify!)
    diagrams/kairos-architecture.drawio  editable draw.io (2 pages: architecture, entry/exit flow)
  contracts/types.ts, config.ts   authoritative types & risk profile
  design/
    preview/index.html            interactive comparison of the 3 UI options
    options/{a,b,c}/DESIGN.md     token sets + component rules (Tailwind v4 / shadcn ready)
    sample-snapshot.json          UI contract example (matches the representative scenario)
    CHOSEN.md                     your pick
  fixtures-spec/                  representative scenario + adapter script (with expected results)
  templates/                      submission README, AI disclosure, time log
  SUBMISSION-CHECKLIST.md
```

## Stack at a glance
Node 24 LTS · pnpm workspaces · TypeScript strict · Vitest · zod · tsx · Biome ·
React 19 + Vite · Tailwind v4 · shadcn/ui · TanStack Query · TanStack Table. No server, DB or network.
