# 10 · UI Panel Spec (React + Vite, read-only)

## Principles
- **Read-only by construction.** Loads `/snapshot.json`. No buttons that change anything, no forms, no fetch to
  anything except the static snapshot. (Allowed UI-only controls: table sort/filter, tabs, theme toggle.)
- **Engine decides, UI displays.** Messages for block reasons come from the snapshot (`entryBlockReasons[].message`).
  The panel never re-implements guards.
- **Money formatting** in one place: `formatCents(48600) → "$486.00"`; quantities as integers;
  per-contract stop ref shown as `79.00¢` (display-only division).
- Visual language from the chosen option in `design/options/*/DESIGN.md` (copied to repo root `DESIGN.md`).

## Layout (single page, responsive: 1 col < 768px, 12-col grid ≥ 1024px)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ KAIROS · Simulation status            [SIMULATED] [MODE: EXIT_ONLY] [HALTED?] │ header
│ fixture: representative-day · generated 12:03:21 UTC · engine 0.1.0           │
├───────────────────────────────────────────────────────────────────────────────┤
│ ⚠ Alert: RISK HALT (if halted) · ⟳ Recovery: RESUME required (if gate)        │ alerts
├──────────────┬──────────────┬──────────────┬──────────────────────────────────┤
│ Cash         │ Reserved     │ Free cash    │ Filled buys today                │ KPI row
│ $495.14      │ $0.00        │ $495.14      │ 1 / 100  ▓░░░░  (+0 pending)     │
│ D $500 · per-buy $5.00      │              │                                  │
├──────────────┴──────────────┴──────────────┴──────────────────────────────────┤
│ Entry-block reasons                       │ Exposure                          │
│ • GLOBAL  MODE_BLOCKS_BUY  Mode EXIT_ONLY │ Total $3.24 / $100.00  ▓░░░░      │
│ • KXB     COOLDOWN_ACTIVE  until 12:04:12 │ G1 $3.24 / $10.00 · slots 1 / 20  │
├───────────────────────────────────────────┴───────────────────────────────────┤
│ Positions (TanStack Table)                                                    │
│ Ticker | Game | Held | Entry qty | Stop ref (B_entry) | Last mark | Exit state  │
│ KXA    | G1   | 4    | 6         | 79.00¢ (474/6)     | 85.00¢    | SELL_UNKNOWN│
├───────────────────────────────────────────────────────────────────────────────┤
│ Tabs: [Open intents] [Audit trace] [Commands]                                 │
│ Audit: filter by kind / code / ticker · sortable time · pagination 25         │
└───────────────────────────────────────────────────────────────────────────────┘
```

## Required fields → snapshot path (R-DEL-02)
| Panel element | Snapshot path |
|---|---|
| Simulated mode badge | `mode` (+ always-visible "SIMULATED" tag) |
| Entry-block reasons | `entryBlockReasons[]` |
| Cash / reservations | `cash.cashCents`, `cash.reservedCents`, `cash.freeCents`, `cash.openingCashDCents`, `cash.perBuyLimitCents` |
| Filled buys out of 100 | `quota.filledBuysToday` / `quota.max` (+ `pendingEntrySlots`) |
| Held quantity | `positions[].heldQty` |
| Stop reference | `positions[].stopRef` |
| Exit state | `positions[].exitState` |
| Halt / recovery | `riskHalt`, `recovery` |

## Semantic status colors (map to each option's tokens)
| State | Token | Meaning |
|---|---|---|
| LIVE | `--status-live` (green) | guarded buys allowed |
| EXIT_ONLY | `--status-warn` (amber) | exits only |
| STOPPING | `--status-stopping` (orange) | cancels only |
| OFF | `--status-off` (neutral) | nothing |
| DEMO | `--status-demo` (violet) | separate ledger |
| RISK HALTED | `--status-danger` (red) | sticky halt |
| Exit WATCHING / LATCHED / SELL_PENDING / SELL_UNKNOWN / RETRY_WAIT / BLOCKED_* / CLOSED | neutral / danger / info / danger-outline / warn / warn-outline / muted |

## Component tree
```
App
└─ QueryClientProvider
   └─ StatusPage                    (useSnapshot() → zod-parsed Snapshot)
      ├─ StatusHeader               (mode badge, simulated tag, meta)
      ├─ StatusAlerts               (halt, recovery)
      ├─ KpiRow → KpiCard ×4        (cash, reserved, free, quota with Progress)
      ├─ BlockReasonsCard
      ├─ ExposureCard               (total + per-game Progress, slots)
      ├─ PositionsTable             (TanStack Table + shadcn Table)
      └─ DetailTabs
         ├─ IntentsTable
         ├─ AuditTable              (column filters: kind, code, ticker; global search)
         └─ CommandsTable           (ledger column; writes highlighted)
```
States: loading (Skeleton), error (Alert with zod issue path), empty (no positions → muted row).

## Panel acceptance
- [ ] Renders `design/sample-snapshot.json` with every required field visible without scrolling on 1440×900.
- [ ] Works at 390px width (stacked cards, tables horizontally scrollable).
- [ ] No element can trigger a write; no network except `GET /snapshot.json`.
- [ ] Smoke test asserts mode text, "1 / 100", a block reason code, "79.00¢", exit state.
