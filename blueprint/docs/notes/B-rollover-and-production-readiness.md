# Note B · Rollover Trace & Production Readiness  (DRAFT — verify every number before submitting)

> Draft prepared in the blueprint. The candidate must re-derive each line, understand it, and adjust
> wording. Uses synthetic timestamps; the IOC does **not** rest overnight — fills straddle midnight only
> because execution reports arrive with latency.

## B.1 Policies used
- Count: an order counts **once**, on the UTC day of its **first positive fill's `executedAtMs`**.
- Gross spend: each fill's fee-inclusive debit is charged to the UTC day of **its own** `executedAtMs`.
- Reservations encumber cash; they never debit it. D = C at the midnight baseline.
- Amounts below use the brief's dollar figures; under the mock 81¢/contract a $2.00 fill isn't reachable
  exactly — the ledger mechanics are identical for any amounts.

## B.2 Expected-ledger trace — main path
Day 1 = 2026-01-01 (D₁ = $500.00 → per-buy 1% = $5.00). Day 2 = 2026-01-02.

| # | Time (UTC) exec / recv | Event | C | Reserved | Free | Day 1 count / spend | Day 2 count / spend |
|---|---|---|---|---|---|---|---|
| 1 | 23:59:59.000 | Admit IOC BUY, original max **$5.00** reserved, slot pending | 500.00 | 5.00 | 495.00 | 0 (+1 pending) / 0.00 | — |
| 2 | 23:59:59.400 / 23:59:59.500 | Fill A **$2.00** fee-incl. (first positive fill) | 498.00 | 3.00 | 495.00 | **1** / **2.00** | — |
| 3 | 00:00:00.000 | **Rollover**: D₂ = C = **$498.00**; per-buy = floor(49 800/100) = **$4.98**; E0₂ = C + L (fresh L required) | 498.00 | 3.00 (carried) | 495.00 | closed: 1 / 2.00 | 0 / 0.00 |
| 4 | 00:00:00.100 / 00:00:02.000 | Fill B **$3.00** (executed day 2, received later). Until 00:00:02.000 the $3.00 stays reserved | 495.00 | 0.00 | 495.00 | 1 / 2.00 | **0** (already counted) / **3.00** |
| 5 | 00:00:02.100 | TERMINAL, cumulative = A+B → nothing left to release; intent CLOSED | 495.00 | 0.00 | 495.00 | 1 / 2.00 | 0 / 3.00 |

Notes
- D₂ is frozen at $498.00 and does **not** change when Fill B is received; the $3.00 debit is day-2 activity.
- The carried $3.00 reservation counts in day-2 exposure (pending buy debit) and encumbers day-2 free cash,
  but consumes **no** day-2 quota slot (the order was counted on day 1).
- The original $5.00 max was approved under day 1's $5.00 limit; day 2's lower $4.98 limit applies only to new orders.

## B.3 Alternate — terminal cancellation of the remainder
| # | Time | Event | C | Reserved | Free | Day 1 | Day 2 |
|---|---|---|---|---|---|---|---|
| 4′ | 00:00:00.100 | TERMINAL, cumulative = Fill A only → release **$3.00** (confirmed unused) | 498.00 | 0.00 | 498.00 | 1 / 2.00 | 0 / 0.00 |

D₂ = $498.00, per-buy $4.98 either way.

## B.4 Unknown first-fill attribution
If the order is **UNKNOWN** at midnight (no fill or terminal report), we cannot tell whether its first fill
executed on day 1 or day 2, nor how much cash it consumed. Conservative handling: keep the full reservation,
keep the pending slot counted against **both** days' quota checks until reconciled, block re-entry on the
contract, and mark the day-2 baseline **unverified**. After reconciliation, attribute by each fill's
`executedAtMs` and release the extra slot exactly once.

## B.5 Why a missing midnight baseline blocks new entries
D and E0 set the per-buy limit, exposure caps and the loss-halt threshold for the whole day. If the baseline
wasn't captured and verified at midnight (process down, valuation stale, UNKNOWN orders, fills in transit),
any value we use is a guess — and cash may have moved since, so it can't be reconstructed later. Entries are
blocked (`MISSING_DAY_BASELINE`) until an operator-verified baseline exists. Exits continue, because the stop
compares against B_entry, which doesn't depend on D or E0.

## B.6 What the mock does not prove → how we'd verify before LIVE
| Not proven | Verification before LIVE |
|---|---|
| Orderbook precision (sub-cent, price/qty encodings, snapshot vs delta) | contract tests against recorded official responses; parser property tests |
| Real fees & rounding | fee-schedule config + reconciliation against account statements |
| API budgets, rate limits, backoff | token bucket + jittered backoff, chaos tests with 429/5xx injection |
| Authentication | keys in a secrets manager, server-side only; rotation runbook |
| Ownership / manual interference | per-order client IDs + position reconciliation loop; halt on unexplained deltas |
| Full depth-based loss valuation | independent valuation service with haircuts; compare against L fixtures |
| Fenced worker takeover | single-writer lease with fencing tokens on every write; failover drills |
| Observability | structured audit log, metrics (rejections, unknowns, latency), alerts on halt/unknown/baseline |

**Separation from the browser UI:** the engine runs as a server-side worker that alone holds credentials and
write access. The browser only reads a status snapshot (as this panel does with `snapshot.json`); operator
actions go through an authenticated, audited control API that the worker validates — the browser never talks
to the exchange. Verification: staged rollout (paper/shadow mode with real data and no writes → reconciliation
diff = 0 for N days → tiny-limit LIVE with manual approval).
