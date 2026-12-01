# 11 · Assumptions (implemented) & Open Questions (for the owner)

Copy the assumptions list into README → "Assumptions". Questions feed Note A.

## Assumptions we implement
| #   | Assumption                                                                                                | Rationale                                                     |
| --- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A1  | `now = event.receivedAtMs` during replay; age = `now − executedAtMs`                                      | injected clock, deterministic                                 |
| A2  | Arm window inclusive at `+60000`                                                                          | brief: "valid crossing exactly at arm expiry"                 |
| A3  | Cooldown starts at the skip/terminal/close time `now`; a new low must have `executedAtMs ≥ cooldownUntil` | "require a new low after cooldown"                            |
| A4  | Daily gross buy cap defaults to `100 × perBuyLimit = D`                                                   | brief names the constraint but gives no number (Q1)           |
| A5  | Entry book = the latest fresh book at admission time; persisted by id                                     | "persist that fresh pre-submission book"                      |
| A6  | B_entry is fixed once the entry intent closes (no top-ups ⇒ entryQty final)                               | "B_entry is neither purchase price nor a trailing high"       |
| A7  | Count/spend attributed to the UTC day of fill `executedAtMs`; order counted once                          | rollover note B                                               |
| A8  | Remaining cost/fees after partial sale = `ceil(total × owned / entryQty)`                                 | conservative exposure                                         |
| A9  | Valuation L fresh iff `now − asOfMs ≤ 2000`; stale L ⇒ no halt evaluation, audited                        | never assume L                                                |
| A10 | STOP: LIVE/EXIT_ONLY → STOPPING; STOPPING → OFF when no open orders; no-op elsewhere                      | brief defines STOPPING permissions only                       |
| A11 | RESUME: clears recovery gate; EXIT_ONLY → LIVE only if not halted; no-op otherwise                        | halt is sticky                                                |
| A12 | Restart always sets `resumeRequired = true`                                                               | "explicit simulated resume before new entries after recovery" |
| A13 | DEMO emits no PRODUCTION writes; demo-ledger trading itself is **not implemented** (disclosed)            | out of scope                                                  |
| A14 | Over-fill (fill qty would exceed planned/owned) is rejected `INVALID_EVENT` and audited, never applied    | safety                                                        |
| A15 | Sell IOC qty = owned − in-flight; only one sell intent in flight per position                             | prevents overselling                                          |
| A16 | `seenEventIds` bounded ring of 10 000; seq checks make older replays fail anyway                          | memory bound                                                  |
| A17 | A replayed fill is audited `kind: FILL_DUPLICATE`, `code: DUPLICATE_EVENT` (types.ts has `FILL_DUPLICATE` only as an `AuditKind`, not a code; `design/sample-snapshot.json` uses it as a code) | keeps types.ts verbatim; "every skip/block carries exactly one ReasonCode" |
| A18 | Cold start with no seed and no saved state: mode `OFF`, day baseline from config but `status: MISSING` | safest default; no writes, no entries until a verified baseline exists |
| A19 | A rejected ack (`accepted: false`) is a confirmed zero-fill (release, slot freed, cooldown); a `submit()` that throws marks the intent `UNKNOWN` + read-only reconcile, never resent | cannot know whether a failed submit reached the venue |
| A20 | Fills that contradict the intent (unknown order, side mismatch, over-fill vs planned/reported qty, price through the IOC limit, sell > owned) and TERMINAL with `cumulative < verified` are rejected `INVALID_EVENT` and leave everything reserved | extends A14; keeping capacity encumbered is the safe side |
| A21 | Every admission failure after a consumed crossing is audited `SKIP <code>` and starts the 60 s cooldown (incl. mode/halt/recovery blocks) | 05 §5.2 "any guard fails → SKIP, cooldown" |
| A22 | A trade rejected by hygiene is not "observed": it changes no state (T1-10). So in T1-09 the first ACCEPTED trade is the 80¢ one and is audited `STARTUP_HIGH` (the specific not-armed reason) rather than the AC table's generic `NOT_ARMED`; behaviour (no arm, no order) is identical | one reason code per non-action; no special case for stale history |
| A23 | "Latched" means `exit.latchedAtMs !== null`. After the trigger the position moves through latched sub-states (`LATCHED` → `SELL_PENDING` / `BLOCKED_NO_BIDS` / `RETRY_WAIT` / `SELL_UNKNOWN`); none of them ever clears the latch. T3-02's "→ LATCHED" is asserted as `latchedAtMs` set with the IOC sell in flight (`SELL_PENDING`) | 05 §5.4 draws `LATCHED → SELL_PENDING` on dispatch |
| A24 | A stale book leaves the exit state unchanged (T3-07 expects `WATCHING`) and is audited `EXIT_BOOK_STALE`; `BLOCKED_STALE_BOOK` is never entered. A TICK retries a due `RETRY_WAIT` only against a latest book that is still fresh | never treat a stale book as a mark or a zero |
| A25 | While a contract has an open intent or position its signal stays `CONSUMED`; a high trade there is audited with the contract-level reason (`UNKNOWN_ORDER_ON_CONTRACT` first, else `ACTIVE_INTENT_OR_POSITION`, kind `BLOCK`) instead of `SIGNAL_CONSUMED`. No order either way | 05 §5.1 "while an intent/position exists, crossings are audited ACTIVE_INTENT_OR_POSITION"; T5-03 |
| A26 | Restore pass: only `PENDING_SUBMIT` / `SUBMITTED` / `UNKNOWN` become `UNKNOWN` (+ one read-only reconcile each); `TERMINAL_AWAITING_FILLS` is kept (the venue already said terminal). `Engine.load` with no saved state, or an invalid / corrupt `state.json`, throws (fail closed); a leftover `.tmp` is ignored | never resend, never start from a guess |
| A27 | Admission checks `RISK_HALTED` before `MODE_BLOCKS_BUY`: a halt always leaves the engine in a non-buying mode, so the mode check would otherwise mask the more specific reason (T6-10) | one, most specific, reason code |
| A28 | STOP cancels ALL open orders (buys and sells, §3.4 "all existing"; Q5 still open for the owner). Cancels are requests: intents and reservations stay until the venue outcome. STOPPING → OFF is checked after STOP, fills, outcomes and TICKs (not on a valuation) | safest reading; T6-05, T6-12 |
| A29 | The loss is re-evaluated after VALUATION, FILL and EXTERNAL_FLOW against the current (fresh) L. `LOSS_EVALUATED` is always audited for VALUATION; after a fill/flow only when it halts. A halt in LIVE also cancels pending buys (R-MOD-02) | trace explains every halt without flooding it |
| A30 | The panel zod-validates `/snapshot.json` and renders nothing from an invalid file (it shows the issue paths instead). It is checked against the real replay export (`apps/panel/public/snapshot.json`); `design/sample-snapshot.json` is correctly rejected because of the A17 code deviation, and a test pins that error state. TanStack Table is pinned to v8 (the version 07-tech-stack names; v9 changed the API) | the UI never displays data the contract does not allow |
| A31 | Panel adds two UI-only controls: a Light / Dark / System theme picker (allowed by 10-ui-panel-spec) and a read-only details sheet opened by clicking any table row (fields, raw JSON, rows linked by ticker / order / intent / event id). No login page: nothing to authenticate in a local static read-only page, and it would contradict "no credentials / no HTTP server" | UI still cannot write; still one GET `/snapshot.json` |
| A32 | UTC-midnight rollover (06 §6.7) runs before the first event received on a new UTC day (a TICK is enough): new D = C (reservations never debit C), E0 = C + L, F = 0, day counters reset. The day is VERIFIED only with a fresh L (≤ 2000 ms) and no UNKNOWN order; otherwise it is MISSING for the whole day (entries blocked with `MISSING_DAY_BASELINE`, exits continue, E0 kept as the best estimate C + last L) and is re-verified at the next midnight (no operator override). Each buy fill counts and debits on the UTC day it executed; a fill executed before midnight but received after the rollover changes C only and is audited with `attributedUtcDate` (Q3). Reservations, intents, latches and the sticky halt carry over. Audited as kind `RECOVERY`, code `DAY_ROLLOVER` (types.ts has the code but no day-specific kind) | never guess a baseline; one count per order |
## Open questions (ask before a real implementation)
| # | Question |
|---|---|
| Q1 | What is the daily gross buy-spend cap, and is it fee-inclusive? |
| Q2 | Is D the opening **total** cash or **free** cash (net of carried reservations) at midnight? |
| Q3 | Should a fill executed before midnight but received after count against the earlier day's quota after that day has closed? |
| Q4 | What is the authoritative valuation source for L and its max age? Which depth/haircut? |
| Q5 | Does STOP need to cancel open SELL orders too, and what ends STOPPING? |
| Q6 | Can an operator clear RISK_HALTED (and with what audit/approval), or only a new day? |
| Q7 | Exact fee schedule and rounding in production (the 1¢/contract is mock only). |
| Q8 | Ownership: how do we distinguish bot-owned from manually-traded contracts in the same account? |
| Q9 | Contradictions found in the source Scenario 1 PDF (see Note A). |
