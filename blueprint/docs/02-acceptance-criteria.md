# 02 · Acceptance Criteria (T1–T6, executable)

Conventions used below
- `T0 = 1_767_268_800_000` (2026-01-01T12:00:00Z). All times are `T0 + n` ms.
- Unless stated, `receivedAtMs == executedAtMs` (fresh) and the engine is in **LIVE**, not halted, no recovery gate,
  D = E0 = C = 50 000¢, F = 0, no exposure, `filledBuysToday = 0`.
- **Standard book `BK(t)`**: `yesBids [[79,10]]`, `noBids [[20,10]]` executed at `t` ⇒ YES ask 80¢ ×10.
- **Standard size**: per-buy limit 500¢, per-contract max debit 80+1 = 81¢ ⇒ q = ⌊500/81⌋ = **6**, reserve **486¢**.
- Every AC is one `it(...)` (or a `describe` row of `it.each`). Each test builds its **own** fixture.
- Assertions must cover **commands, quantities, state, reservations and audit reason codes**.

---

## T1 · Signal lifecycle and consumed skips  (`engine/test/t1-signal.test.ts`)

| AC | Given | When | Then |
|---|---|---|---|
| T1-01 happy path | `BK(T0+4500)` | trade 79 @T0+1000, trade 80 @T0+5000 | exactly 1 `PLACE_ORDER` {side BUY, tif IOC, limit 80, qty 6}; reservation 486; `pendingEntrySlots=1`; signal `CONSUMED`; audit `ARMED`,`CROSSING`,`ADMITTED`,`DISPATCHED` |
| T1-02 startup high | fresh book | first trade 85 @T0+1000, then 80 @T0+2000 | 0 commands; audit `STARTUP_HIGH` / `NOT_ARMED` |
| T1-03 arm expiry | low 79 @T0+1000, `BK(T0+60500)` | trade 80 @T0+61001 | 0 commands; `ARM_EXPIRED` |
| T1-04 crossing exactly at expiry | low 79 @T0+1000, `BK(T0+60500)` | trade 80 @T0+61000 | 1 BUY (window inclusive) |
| T1-05 arm renewal | low 79 @T0+1000, low 78 @T0+50000, `BK(T0+100000)` | trade 80 @T0+100500 | 1 BUY (renewed expiry = T0+110000) |
| T1-06 duplicate | happy path | resend crossing event (same `id`) | still exactly 1 BUY total; `DUPLICATE_EVENT` |
| T1-07 replay / out-of-order | happy path inputs, crossing has seq 2 | new id, seq 2 (or 1), price 80 | 0 extra commands; `OUT_OF_ORDER` |
| T1-08 stale crossing | low 79 @T0+1000 | trade 80 exec T0+5000 **recv T0+7001** | 0 commands; `STALE_EVENT` |
| T1-09 stale low cannot arm | — | low 79 exec T0+1000 recv T0+3001, then fresh 80 @T0+3500 | 0 commands; `STALE_EVENT`, `NOT_ARMED` |
| T1-10 future timestamp | — | trade exec T0+5000 recv T0+4000 | rejected `FUTURE_TIMESTAMP`; no state change |
| T1-11 81¢ ask skip is consumed | low 79 @T0+1000, book `noBids [[19,10]]` @T0+4500 | trade 80 @T0+5000 | 0 commands; `SKIP ASK_ABOVE_CAP`; `COOLDOWN_STARTED` until T0+65000 |
| T1-12 no revival on cheaper quote | after T1-11 | book `noBids [[20,10]]` @T0+6000 + trade 79 @T0+6500 + trade 80 @T0+7000 | 0 commands; `COOLDOWN_ACTIVE` / `SIGNAL_CONSUMED` |
| T1-13 re-qualify after cooldown | after T1-11 | low 79 @T0+65000, `BK(T0+70000)`, trade 80 @T0+70500 | exactly 1 BUY |
| T1-14 low during cooldown doesn't count | after T1-11 | low 79 @T0+64000 (inside cooldown), trade 80 @T0+66000 | 0 commands; `NEEDS_NEW_LOW` |
| T1-15 zero-fill can't revive | T1-01 then `ORDER_OUTCOME TERMINAL cumulative 0` | cheaper book + trade 80 again | 0 commands; reservation released 486; slot released; cooldown started |

## T2 · Fee-inclusive sizing and selling depth  (`t2-sizing.test.ts`)

| AC | Given | When | Then |
|---|---|---|---|
| T2-01 sizing | D=50 000, free 50 000, `BK` (YES 79×10, NO 20×10) | valid crossing | qty **6**, limit 80, reserve **486** (6×80 + 6 fee); 7 would be 567 > 500 |
| T2-02 original-book reference | T2-01 + fill 6@80 fee 6 + TERMINAL 6 | — | position `entryBookId` = the pre-submission book id; `stopRef = {proceeds 474, qty 6}` (=79¢); cash 49 514; exposure 486; reservation removed |
| T2-03 absent YES depth | book YES `[]`, NO 20×10 | valid crossing | 0 commands; `INSUFFICIENT_SELL_DEPTH` |
| T2-04 insufficient YES depth | YES 79×5, NO 20×10 | valid crossing | 0 commands; `INSUFFICIENT_SELL_DEPTH` (**not** resized to 5) |
| T2-05 depth outside band | YES 79×3 + 76×10 (band ≥ 77) | valid crossing | 0 commands; `INSUFFICIENT_SELL_DEPTH` |
| T2-06 ask depth caps q | YES 79×10, NO 20×4 | valid crossing | qty 4, reserve 324 |
| T2-07 deposit never raises D | `EXTERNAL_FLOW +10 000` | next valid crossing | D still 50 000, per-buy 500, qty 6; C 60 000; F 10 000 |
| T2-08 sale / fee reconciliation never raises D | after a sell fill | read state | D 50 000, per-buy 500 unchanged |

## T3 · Fixed, latched exits  (`t3-exit.test.ts`)
Given position from T2-02 (owned 6, stopRef 474/6 = 79¢).

| AC | When (fresh book YES bids) | Then |
|---|---|---|
| T3-01 equality | `[[79,10]]` | B = 474/6 = B_entry → **no** exit; state `WATCHING` |
| T3-02 trigger | `[[78,10]]` | B = 468/6 < 474/6 → `LATCHED`; `PLACE_ORDER SELL qty 6 limit 76` |
| T3-03 partial + rebound stays latched | T3-02, fill 2@78 fee 2, `TERMINAL cumulative 2` at `tT`; book `[[85,10]]` at `tT+1000` | owned 4; state `RETRY_WAIT`; **no** sell; `EXIT_RETRY_WAIT`; latch held |
| T3-04 retry priced from fresh bid | book `[[85,10]]` at `tT+2000` | `SELL qty 4 limit 83` (85−2, **not** 79−2) |
| T3-05 75¢ best bid | `[[75,10]]` | latch; `SELL qty 6 limit 73` |
| T3-06 no bids | `[]` (fresh) | latch (B=0); **no** command; `EXIT_NO_BIDS`; state `BLOCKED_NO_BIDS`; owned still 6 |
| T3-07 stale book | `[[70,10]]` executed now−2001 | no trigger, no mark, state `WATCHING`; `EXIT_BOOK_STALE` |
| T3-08 no oversell (in flight) | T3-02 sell pending; another fresh `[[77,10]]` | no second sell; `EXIT_SELL_PENDING` |
| T3-09 no oversell (qty) | after T3-03 | every later sell qty ≤ owned − in-flight (4) |
| T3-10 save/load keeps reference & latch | T3-03 → save → new engine.load | stopRef 474/6, `entryBookId`, `LATCHED`/`RETRY_WAIT`, soldQty 2 all identical |
| T3-11 thin book unfillable = 0 | owned 6, book `[[80,2]]` | B = 160/6 < 79 → trigger (fresh book: unfillable adds 0) |

## T4 · Quota, exposure and concurrent requests  (`t4-quota-concurrency.test.ts`)

| AC | Given | When | Then |
|---|---|---|---|
| T4-01 concurrent admission | `filledBuysToday=99`; tickers A (game G1) & B (game G2) both armed with fresh books; adapter `submit()` uses a deferred promise | `await Promise.all([handle(crossA), handle(crossB)])` | exactly **1** `PLACE_ORDER` in `adapter.writeLog`; the other audited `DAILY_BUY_QUOTA`; `pendingEntrySlots=1`; one reservation |
| T4-02 gate is real | same as T4-01 with the admission gate replaced by a no-op (test seam) | same | test **fails** (2 orders) — proves T4-01 is meaningful (keep as `it.fails` or documented mutation check) |
| T4-03 first partial fill converts slot | T4-01 admitted order (q 6) | fill 2@80 fee 2 | `filledBuysToday=100`, `pendingEntrySlots=0`, reservation remaining 486−162=324 |
| T4-04 later fills don't count | T4-03 | fill 1@80 fee 1, then `TERMINAL cumulative 3` | count stays 100; remaining 243 released once; position owned 3 |
| T4-05 zero-fill releases slot | T4-01 admitted order | `TERMINAL cumulative 0` | `pendingEntrySlots=0`, `filledBuysToday=99`, reservation 486 released, cooldown started |
| T4-06 exit works at 100 | `filledBuysToday=100`, held position | triggering fresh book | SELL emitted |
| T4-07 total cap equality | exposure seeded 9 919 (other games) | valid crossing | qty 1, reserve 81, total = 10 000 ✔ |
| T4-08 total cap +1¢ | exposure seeded 9 920 | valid crossing | 0 commands; `SIZE_ZERO_TOTAL_EXPOSURE` |
| T4-09 per-game equality incl. pending | same game G1: ticker A2 pending reservation 486 + position A3 cost 433 = 919 | crossing on A1 (G1) | qty 1, game exposure = 1 000 ✔ |
| T4-10 per-game +1¢ | same with 920 | crossing on A1 | 0 commands; `SIZE_ZERO_GAME_EXPOSURE` |
| T4-11 slot cap | 20 active intents/positions | valid crossing on a 21st contract | `SLOT_CAP` |
| T4-12 one intent per contract | open intent on A | another valid crossing on A | `ACTIVE_INTENT_OR_POSITION` |

## T5 · Unknown outcomes and restart  (`t5-unknown-restart.test.ts`)

| AC | Given | When | Then |
|---|---|---|---|
| T5-01 UNKNOWN keeps obligations | T1-01 order | `ORDER_OUTCOME UNKNOWN` | reservation 486 kept; `pendingEntrySlots=1`; exposure 486; intent `UNKNOWN` |
| T5-02 restart does not resend | T5-01 → `save()` → `Engine.load()` with a fresh adapter | load | `adapter.writeLog` empty; one `RECONCILE_ORDER` (read-only); `recovery.resumeRequired=true`; same reservation/quota/exposure |
| T5-03 no re-entry on that contract | after T5-02 + `RESUME` | valid crossing on same ticker | 0 commands; `UNKNOWN_ORDER_ON_CONTRACT` |
| T5-04 no silent resume | after T5-02 (no RESUME) | valid crossing on another ticker | 0 commands; `RECOVERY_RESUME_REQUIRED` |
| T5-05 reconcile partial + terminal | after T5-02 | fill f1 2@80 fee 2, `TERMINAL cumulative 2` | owned 2; `filledBuysToday` +1; reservation: 162 consumed, 324 released, **exactly one** `RESERVATION_RELEASED` |
| T5-06 replayed fill | after T5-05 | fill f1 again | `FILL_DUPLICATE`; owned 2; count, cash, reservations unchanged |
| T5-07 terminal before fill | intent q6 | `TERMINAL cumulative 2` then fill 2 | status `TERMINAL_AWAITING_FILLS`; 324 released, 162 held until the fill arrives; then `CLOSED` |
| T5-08 UNKNOWN exit blocks duplicate sells | latched exit, sell intent | `UNKNOWN` then triggering fresh books (also after save/load) | no further `SELL`; `EXIT_SELL_UNKNOWN` |
| T5-09 crash between persist and ack | intent persisted as `PENDING_SUBMIT`, process "dies" | load | intent → `UNKNOWN`; no resend |

## T6 · Modes and loss halt  (`t6-modes-halt.test.ts`)

| AC | Given | When | Then |
|---|---|---|---|
| T6-01 PAUSE matrix | each of LIVE, EXIT_ONLY, OFF, DEMO, STOPPING | `PAUSE` | LIVE→EXIT_ONLY; EXIT_ONLY→EXIT_ONLY; OFF→OFF; DEMO→DEMO; STOPPING→STOPPING |
| T6-02 repeated EXIT_ONLY | EXIT_ONLY | `PAUSE` ×3 | mode unchanged; 0 writes; `MODE_UNCHANGED` ×3 |
| T6-03 OFF emits nothing | OFF with open buy intent + triggering book + crossing | events | **0** write commands (no cancel either) |
| T6-04 DEMO no production writes | DEMO + same stimuli | events | 0 `ledger:'PRODUCTION'` writes |
| T6-05 STOPPING only cancels | LIVE with open buy intent → `STOP` | then crossing + triggering book | only `CANCEL_ORDER` for the existing order; no BUY, no SELL |
| T6-06 EXIT_ONLY cancels pending buys, keeps exits | LIVE with open buy intent + held position → `PAUSE` | triggering book | `CANCEL_ORDER` for pending buy; SELL for latched position; no BUY |
| T6-07 loss equality halts | E0 50 000, F 0, C 40 000 | `VALUATION L=7 500` | loss 2 500 ≥ 2 500 → `HALT_TRIGGERED`; LIVE→EXIT_ONLY; `riskHalt.halted` |
| T6-08 below threshold | same | `VALUATION L=7 600` | loss 2 400 → no halt |
| T6-09 allocation can't hide loss | C 40 000 | `EXTERNAL_FLOW +10 000` (C 50 000, F 10 000) then `L=7 500` | loss = 50 000+10 000−50 000−7 500 = 2 500 → halt |
| T6-10 halt blocks buys, keeps latched exits, no liquidation | halted, 1 latched + 1 untriggered position | crossing + books | no BUY (`RISK_HALTED`); SELL only for latched; untriggered untouched |
| T6-11 halt is sticky | halted | save/load, price recovery (L↑), deposit, `RESUME` | still halted; `RESUME_REJECTED`; mode stays EXIT_ONLY |
| T6-12 halt in OFF/DEMO/STOPPING | each | loss ≥ threshold | `riskHalt.halted=true`; mode unchanged; no new write permission |

---

## Definition of Done (whole project)
- [ ] `pnpm test` green, no network, no credentials, deterministic (run twice → identical snapshot hash).
- [ ] `pnpm replay fixtures/scenarios/<name>.json` writes `out/snapshot.json` + `out/trace.jsonl`.
- [ ] `pnpm --filter panel dev` shows the snapshot; `pnpm --filter panel build` passes typecheck.
- [ ] README checklist maps every AC above to ✅ / ⚠ partial / ❌ with reason.
- [ ] Notes A & B ≤ 2 pages combined; AI disclosure present; time spent reported.
