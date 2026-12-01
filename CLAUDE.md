# CLAUDE.md: Kairos Safe Trading Simulation (candidate assessment)

You are implementing a **local, deterministic prototype** for a timeboxed developer assessment.
The full specification is in `blueprint/`. Read it in this order before writing code:

1. `blueprint/docs/00-scope.md`: boundaries & scoring (NON-NEGOTIABLE rules)
2. `blueprint/docs/01-requirements.md`: requirement IDs (R-xxx)
3. `blueprint/docs/02-acceptance-criteria.md`: every test case with exact numbers (T1–T6)
4. `blueprint/contracts/types.ts` + `config.ts`: **authoritative** types. Copy them; don't redesign them.
5. `blueprint/docs/03-architecture.md`: repo layout, pipeline, admission gate, persistence
6. `blueprint/docs/05-flows-and-state-machines.md` and `06-ledger-and-risk-math.md`: the rules as diagrams/formulas
7. `blueprint/docs/09-implementation-plan.md`: phases P0–P8 with exit criteria
8. Only at P7: `blueprint/docs/10-ui-panel-spec.md` + `blueprint/design/CHOSEN.md` → `blueprint/design/options/<choice>/DESIGN.md`

The assessment brief is `blueprint/source/Kairos_Developer_Assessment_Candidate.pdf`; its page 2 mock profile wins any conflict.
The separate background "Scenario 1" PDF (needed only for Note A) goes in `blueprint/source/scenario-1.pdf` once the candidate adds it.

## Hard rules (violating any = failure; stop and ask instead)
- NO network at runtime: no `fetch`, `http`, `https`, `net`, `ws`, axios or exchange SDKs in `packages/` or `apps/replay`.
  Package installation is allowed.
- NO real/demo exchange connectors, API keys, credentials, `.env` files, HTTP server, database, deployment.
- NO `Date.now()`, `new Date()` without an argument, `Math.random()`, `setTimeout`/sleeps in engine code. Use the injected `Clock`
  and deterministic counters for IDs.
- Money = **integer cents**; quantities = whole contracts. No floats in engine state. Compare B(q) by cross-multiplication.
- The UI is **read-only**: no buttons or forms that mutate anything. It only fetches `/snapshot.json`.
- Never claim "production-ready". Unimplemented items must be listed honestly in README.
- Don't add features beyond the brief. More features don't score; unsafe behavior blocks progression.

## Engineering conventions
- pnpm workspace; Node 24 LTS; TypeScript strict (+ `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`); Biome; Vitest.
- `packages/engine/src/core/**` holds **pure, synchronous** functions `(state, input, config, now) → { state, commands, audit }`.
  Treat state immutably (return new objects, or use `structuredClone` at the shell boundary). No I/O in core.
- `shell/engine.ts` is the only place that awaits: the gate, the store and the adapter.
- Every skip/block emits exactly one `ReasonCode`. Every requirement-bearing branch has a `// R-XXX-NN` comment.
- One test per AC row, named with its AC id: `it('T3-04 retry priced from fresh bid (85-2=83)', …)`.
- Run `assertInvariants(state)` after every handled event in tests.
- Keep files small (≤ 250 lines). Prefer named exports. No default exports except React components.
- Library use must have a one-line purpose in README (the brief requires it).

## Commands (create them in P0)
```
pnpm install
pnpm test                 # all tests (engine + replay + panel smoke)
pnpm typecheck
pnpm lint
pnpm check:no-network
pnpm replay:demo          # → out/representative/{snapshot.json,trace.jsonl,commands.json,state.json} + copies to panel
pnpm panel                # vite dev server for the read-only panel
pnpm panel:build
```

## Workflow
- Work phase by phase (P0→P8). At the end of each phase, run `pnpm typecheck && pnpm test` and stop if anything is red.
  Then append the phase and its elapsed time to `docs/TIME-LOG.md`, and commit `phase N: …`.
- When a rule in the brief is ambiguous, take the assumption already listed in
  `blueprint/docs/11-assumptions-and-open-questions.md`. If it isn't listed, choose the **safer** behavior
  (block or keep reserved), add it to that file, and mention it in the README.
- If a test can't pass inside the timebox, mark it `it.todo`/`it.fails` with a reason and list it in the README
  checklist. Never delete or weaken an assertion to go green.
- Copy the provided fixtures from `blueprint/fixtures-spec/` to `fixtures/`.
- At P8, write the final docs in `docs/` (notes A & B from the drafts in `blueprint/docs/notes/`,
  `AI-DISCLOSURE.md`, the draw.io diagram) and the submission `README.md` from `blueprint/templates/SUBMISSION-README.md`.

## Definition of done
Everything in `blueprint/SUBMISSION-CHECKLIST.md` is ticked or explicitly marked partial or not implemented with a reason.
