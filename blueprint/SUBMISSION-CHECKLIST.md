# Submission checklist (from brief §5)

## Code
- [ ] Source: contracts, engine, scripted adapter, JSON store, replay runner, React/Vite panel
- [ ] `pnpm-lock.yaml` committed; **no** `node_modules`, no `.env`, no secrets, no credentials
- [ ] Mock fixtures in `fixtures/` (representative + any used by the replay tests)
- [ ] `pnpm test` green offline; `pnpm check:no-network` green
- [ ] Tests for all six public groups T1–T6, with assertions on commands, quantities, state and reservations

## Exports
- [ ] `out/representative/snapshot.json`, `trace.jsonl`, `commands.json` committed (representative state and action trace)
- [ ] Panel loads the snapshot and shows mode, entry-block reasons, cash/reservations, filled buys /100, held qty, stop ref, exit state

## Docs (Notes A + B ≤ 2 pages combined)
- [ ] README: exact install/test/replay/UI commands, runtime version, assumptions, T1–T6 checklist (✅/⚠/❌), time spent, known limitations
- [ ] Note A: contradictions in the source PDF with quotes and corrected arithmetic, plus questions for the owner
- [ ] Note B: rollover ledger trace (main and cancellation paths), unknown first-fill attribution, missing baseline, what the mock doesn't prove, UI separation and LIVE verification
- [ ] `docs/AI-DISCLOSURE.md`
- [ ] Optional: `docs/diagrams/kairos-architecture.drawio` (editable draw.io, as the brief requests for visuals)
- [ ] Optional: 2-minute screen recording

## Walkthrough prep (30 min + a small change)
- [ ] Can explain every module; rehearse adding a small rule (e.g. change cooldown or add a reason code) end to end
- [ ] Know why the gate is needed (T4-02 mutation check) and why restart marks intents UNKNOWN
