# Submission checklist (from brief §5)

Status after P8. `[x]` done and verified · `[~]` partial (reason given) · `[ ]` not done (owner: candidate).

## Code
- [x] Source: contracts, engine, scripted adapter, JSON store, replay runner, React/Vite panel
- [x] `pnpm-lock.yaml` committed; **no** `node_modules`, no `.env`, no secrets, no credentials (`check:no-network` also fails on any `.env*`)
- [x] Mock fixtures in `fixtures/` (representative + any used by the replay tests)
- [x] `pnpm test` green offline (248 passed, T4-02 intentional `it.fails`); `pnpm check:no-network` green
- [x] Tests for all six public groups T1–T6, with assertions on commands, quantities, state and reservations

## Exports
- [x] `out/representative/snapshot.json`, `trace.jsonl`, `commands.json` committed (representative state and action trace)
- [x] Panel loads the snapshot and shows mode, entry-block reasons, cash/reservations, filled buys /100, held qty, stop ref, exit state

## Docs (Notes A + B ≤ 2 pages combined)
Measured: both notes render to at most 2 A4 pages (10 pt, 1.6 cm margins).

- [x] README: exact install/test/replay/UI commands, runtime version, assumptions, T1–T6 checklist (✅/⚠/❌), time spent, known limitations (candidate still adds own review time)
- [~] Note A: no separate Scenario 1 background PDF was supplied (only the brief), so it cannot be quoted; the note says so, reviews the brief's own numbers (5 inconsistencies with corrected arithmetic) and asks the owner for the PDF
- [x] Note B: rollover ledger trace (main and cancellation paths), unknown first-fill attribution, missing baseline, what the mock doesn't prove, UI separation and LIVE verification (numbers re-derived). Rollover itself is now implemented too (`core/day.ts`, A32, `pnpm replay:rollover`)
- [~] `docs/AI-DISCLOSURE.md`: tools, contributions and validation filled in; **"What I wrote or changed myself" must be written by the candidate**
- [x] Optional: `docs/diagrams/kairos-architecture.drawio` (editable draw.io, as the brief requests for visuals)
- [ ] Optional: 2-minute screen recording (not made)

## Walkthrough prep (30 min + a small change), candidate
- [ ] Can explain every module; rehearse adding a small rule (e.g. change cooldown or add a reason code) end to end
- [ ] Know why the gate is needed (T4-02 mutation check) and why restart marks intents UNKNOWN
