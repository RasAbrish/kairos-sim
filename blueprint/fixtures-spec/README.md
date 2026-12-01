# Fixtures spec

## Files provided (ready to copy)
| File | Copy to | Purpose |
|---|---|---|
| `scenarios/representative-day.json` | `fixtures/scenarios/` | end-to-end replay. Its `expected` block is asserted by `apps/replay/test/cli.test.ts` |
| `scripts/representative.json` | `fixtures/scripts/` | adapter script for the scenario above |

`expected` in the scenario is test-only metadata (the runner ignores it). Values were hand-derived:
C = 50 000 − 486 + (156 − 2) = **49 668**; exposure = ⌈480·4/6⌉ + ⌈6·4/6⌉ = **324**; loss = 50 000 − 49 668 − 328 = **4**.

## Per-group fixtures (build in code, not JSON)
The T1–T6 tests build fixtures with the helpers in `blueprint/docs/08-test-plan.md` so each test is
self-contained and readable. Do **not** share mutable fixtures between tests. Do **not** execute 100 trades
to reach the quota: seed `filledBuysToday: 99`.

| Group | Seeds | Key builders |
|---|---|---|
| T1 | default | `trade`, `book`, `terminal` |
| T2 | default; `flow(+10000)` | `book({ yes, no })`, `fill`, `terminal` |
| T3 | position from T2-02 via `seedPosition({ owned: 6, stopRef: {474,6}, entryBookId })` | `book`, `fill(side SELL)`, `terminal`, `MemoryStore` round-trip |
| T4 | `filledBuysToday: 99`; exposure seeds 9 919 / 9 920; game G1 seeds 919 / 920; 20 slots | `deferSubmit` adapter, `NoopGate` |
| T5 | default + `JsonFileStore` in a tmp dir (`fs.mkdtemp`) | `unknown`, `Engine.load` |
| T6 | modes LIVE/EXIT_ONLY/OFF/DEMO/STOPPING; `C: 40000`, `F: 0`, valuations | `op`, `valuation`, `flow` |

Exposure seed for T4-07 (9 919 across ≥ 10 games, each ≤ 1 000): nine positions of 1 000¢ in G3…G11 +
one of 919¢ in G12. That is 10 slots, under the 20-slot cap.
