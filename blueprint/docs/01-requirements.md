# 01 · Requirements Register (traceable)

Every requirement has an ID. Code comments and tests reference these IDs
(e.g. `// R-SIG-04` / `it('R-SIG-04 crossing exactly at arm expiry is valid')`).

## Event hygiene (R-EVT)
| ID | Requirement |
|---|---|
| R-EVT-01 | Reject duplicate event IDs (global) → `DUPLICATE_EVENT`, no state change. |
| R-EVT-02 | Per-ticker, per-stream (`TRADE`, `BOOK`) `seq` must be strictly increasing; else `OUT_OF_ORDER`. |
| R-EVT-03 | `executedAtMs > now` → `FUTURE_TIMESTAMP`, rejected. |
| R-EVT-04 | Trade stale if `now − executedAtMs > 2000`; book stale if `now − executedAtMs > 2000` → `STALE_EVENT`. Stale trades never arm/cross. Stale books never trigger stops and are **not** a zero mark. |
| R-EVT-05 | Fills dedupe by `fillId`; a replayed fill changes nothing (`FILL_DUPLICATE`). |
| R-EVT-06 | Injected clock; replay sets `now = event.receivedAtMs` before handling. No real sleeps. |

## Signal (R-SIG)
| ID | Requirement |
|---|---|
| R-SIG-01 | Fresh, ordered trade ≤79¢ arms for 60 s from its **execution** time. |
| R-SIG-02 | A newer qualifying low renews the arm while eligible (not consumed / not in cooldown). |
| R-SIG-03 | First crossing (prev accepted trade <80¢ → current ≥80¢) within the window consumes the arm **once**. |
| R-SIG-04 | Window is inclusive: crossing at `executedAtMs == armedAt + 60000` is valid; `+60001` is expired. |
| R-SIG-05 | Already-high startup (first observed trade ≥80¢), duplicate, replay, out-of-order, stale, future events cannot trigger. |
| R-SIG-06 | A consumed crossing that is skipped, zero-filled or rejected cannot revive on cheaper quotes. |
| R-SIG-07 | Cooldown 60 s after: skip, confirmed unsuccessful attempt, or closed position. After cooldown a **new** ≤79¢ low (executed ≥ cooldownUntil) and a **new** crossing are required. |
| R-SIG-08 | UNKNOWN orders on a contract prohibit re-entry on that contract. |

## Entry admission & sizing (R-ENT)
| ID | Requirement |
|---|---|
| R-ENT-01 | Submit at most one mock **IOC BUY**, limit capped at 80¢, only after all guards pass. |
| R-ENT-02 | Needs a fresh book. YES ask = 100 − NO bid. Best ask must be ≤80¢ else `ASK_ABOVE_CAP` (skip, consumed). |
| R-ENT-03 | Quantity = largest whole q with `q × (80 + fee)` ≤ min(per-buy 1% of D, free cash, remaining daily gross spend, total exposure headroom, per-game headroom), also q ≤ eligible ask depth (NO levels with price ≥ 20). q = 0 → skip. |
| R-ENT-04 | Sell-depth guard: Σ YES bid qty at price ≥ max(1, bestYesBid − 2) must be ≥ q. If not → skip (`INSUFFICIENT_SELL_DEPTH`), **do not resize down**. |
| R-ENT-05 | Persist the pre-submission book; B_entry(q) computed from its YES bids for **actual filled** q. |
| R-ENT-06 | Atomic admission: `filledBuysToday + pendingEntrySlots + 1 ≤ 100` AND cash/spend/exposure/20-slot checks, then reserve, persist, dispatch — all inside one serial boundary. |
| R-ENT-07 | Exposure aggregated per gameId across tickers. One active intent/position per contract. |
| R-ENT-08 | Partial fills become positions; never top up. |
| R-ENT-09 | D and per-buy allocation are frozen for the day; deposits, sales or fee reconciliation never change them. |

## Exit (R-EXT)
| ID | Requirement |
|---|---|
| R-EXT-01 | B(q) = gross proceeds through current fresh YES depth ÷ verified owned q. Unfillable q adds 0 (fresh book only). |
| R-EXT-02 | Trigger iff `B(q) < B_entry(q)` (strict). Compare as rationals: `procNow × qEntry < procEntry × qNow`. |
| R-EXT-03 | Stale/missing book → no evaluation, no trigger (`EXIT_BOOK_STALE`), never treated as zero. |
| R-EXT-04 | Exit latches; survives rebounds, partial sells, save/load. |
| R-EXT-05 | Each IOC sell: limit = max(1, fresh bestYesBid − 2) — never entry − 2; qty ≤ verified owned − qty in flight. |
| R-EXT-06 | No bids → `BLOCKED_NO_BIDS`, nothing sold, no fake closure. |
| R-EXT-07 | After a terminal/reconciled partial exit, retry only if `now − terminalAt ≥ 2000` and book fresh. |
| R-EXT-08 | UNKNOWN sell forbids any further sell until reconciled. |
| R-EXT-09 | Exits keep working at 100 filled buys and while risk-halted (where mode permits). |

## Ledger (R-LED)
| ID | Requirement |
|---|---|
| R-LED-01 | Ack/orderId alone is not a fill. |
| R-LED-02 | Any positive fill counts its buy order once (per order, on its first fill's UTC day). |
| R-LED-03 | Fills replace reservation portions with verified cost+fee; unresolved allowance stays reserved; release only confirmed unused allowance. |
| R-LED-04 | Sales never refund daily buy count or gross buy spend. |
| R-LED-05 | Exposure = remaining entry cost + entry fees of positions + max pending buy debits (not market value). |
| R-LED-06 | Reservations encumber cash (free = C − Σ reserved remaining) but never debit C twice. |
| R-LED-07 | Daily loss = max(0, E0 + F − C − L). Halt when loss ≥ 5% of E0 (equality triggers). |

## Modes & recovery (R-MOD / R-REC)
| ID | Requirement |
|---|---|
| R-MOD-01 | LIVE: guarded buys + verified exits + cancels. |
| R-MOD-02 | EXIT_ONLY: no buys; cancels/reconciles pending buys; continues approved exits. |
| R-MOD-03 | OFF: emits **no** write commands (not even cancel). |
| R-MOD-04 | DEMO: separate ledger; never emits PRODUCTION writes; cannot activate production management. |
| R-MOD-05 | STOPPING: only cancel/reconcile of existing orders. No new buy, no sell. |
| R-MOD-06 | PAUSE: LIVE→EXIT_ONLY; idempotent in EXIT_ONLY; OFF/STOPPING/DEMO unchanged. |
| R-MOD-07 | Loss halt: persist `riskHalt`, block buys; LIVE→EXIT_ONLY; other modes gain nothing; no auto-sell of untriggered positions; restart/price recovery/deposit cannot clear it. |
| R-REC-01 | Save/load preserves unresolved intents and reservations. |
| R-REC-02 | On load, any PENDING_SUBMIT/SUBMITTED intent becomes UNKNOWN; never blindly resubmit; emit read-only RECONCILE. |
| R-REC-03 | After recovery, new entries require explicit `RESUME` operator action. |

## Deliverables (R-DEL)
| ID | Requirement |
|---|---|
| R-DEL-01 | Replay command exporting state + command/audit trace with skip/block reasons. |
| R-DEL-02 | React/Vite panel shows: mode, entry-block reasons, cash/reservations, filled buys /100, held qty, stop ref, exit state. |
| R-DEL-03 | README: install/test/replay/UI commands, runtime version, assumptions, T1–T6 checklist, time, limitations. |
| R-DEL-04 | Notes A + B (≤ 2 pages combined), AI/library disclosure, representative exported trace. |
| R-DEL-05 | No node_modules, no secrets, lockfile included. |
