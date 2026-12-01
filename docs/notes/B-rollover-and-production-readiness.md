# Note B · Rollover trace and production readiness

Rollover is implemented (`core/day.ts`, A32); `pnpm replay:rollover` replays this case with the mock's real
numbers (2 + 4 contracts, D₂ = $498.38). Below is the required written trace in the brief's dollars.
Synthetic timestamps; the IOC does not rest overnight: fills straddle midnight only because execution
reports arrive late. Amounts are the brief's dollar figures (see Note A §A.1 for why this exact $2 + $3 split
cannot occur as one mock order; the ledger mechanics are the same for any amounts).

**Policies.** An order counts **once**, on the UTC day of its first positive fill's `executedAtMs`. Each fill's
fee-inclusive debit goes to the UTC day of **its own** `executedAtMs`. Reservations encumber cash but never
debit it. The new day's D is total cash C at midnight (the brief's "opening allocated cash"; Q2 asks whether
it should be free cash instead, which would give $495.00 and a $4.95 limit here).

## B.1 Main path: $3 fill executed after midnight, received later
Day 1 = 2026-01-01, D₁ = $500.00 → 1 % limit $5.00. Day 2 = 2026-01-02.

| # | UTC exec / recv | Event | C | Reserved | Free | Day 1 count / debits | Day 2 count / debits |
|---|---|---|---|---|---|---|---|
| 1 | 23:59:59.000 | Admit IOC BUY, original max **$5.00** reserved, slot pending | 500.00 | 5.00 | 495.00 | 0 (+1 pending) / 0.00 | n/a |
| 2 | 23:59:59.400 / .500 | Fill A **$2.00** fee-incl., first positive fill | 498.00 | 3.00 | 495.00 | **1** / **2.00** | n/a |
| 3 | 00:00:00.000 | **Rollover**: D₂ = C = **$498.00** → limit ⌊49 800 × 1 %⌋ = **$4.98**; E0₂ = C + L (needs a fresh L) | 498.00 | 3.00 carried | 495.00 | closed: 1 / 2.00 | 0 / 0.00 |
| 4 | 00:00:00.100 / 00:00:02.000 | Fill B **$3.00**. Until it is received at 00:00:02 the $3.00 stays reserved | 495.00 | 0.00 | 495.00 | 1 / 2.00 | **0** (already counted) / **3.00** |
| 5 | 00:00:02.100 | TERMINAL, cumulative = A + B → nothing left to release; intent CLOSED | 495.00 | 0.00 | 495.00 | 1 / 2.00 | 0 / 3.00 |

D₂ stays frozen at $498.00 when Fill B lands. The carried $3.00 counts in day-2 exposure (pending buy debit)
and day-2 free cash, but uses **no** day-2 quota slot. The $5.00 maximum was approved under day 1's limit;
day 2's $4.98 applies only to new orders.

## B.2 Alternate: terminal cancellation of the remainder
| # | UTC | Event | C | Reserved | Free | Day 1 | Day 2 |
|---|---|---|---|---|---|---|---|
| 4′ | 00:00:00.100 | TERMINAL, cumulative = Fill A only → release **$3.00** (confirmed unused) | 498.00 | 0.00 | 498.00 | 1 / 2.00 | 0 / 0.00 |

D₂ = $498.00 and the limit $4.98 either way, because the midnight baseline uses C, which reservations do not touch.

## B.3 Unknown first-fill attribution
If the order is UNKNOWN at midnight we cannot tell whether its first fill executed on day 1 or day 2, nor how
much cash it used. Conservative handling: keep the full reservation; count its pending slot against **both**
days' quota until reconciled; block re-entry on the contract (as the engine already does for any UNKNOWN);
mark the day-2 baseline unverified. After reconciliation, attribute each fill by its `executedAtMs` and
release the extra slot exactly once.

## B.4 Why a missing midnight baseline blocks new entries
D and E0 set the day's per-buy limit, exposure caps and loss-halt threshold. If they were not captured and
verified at midnight (process down, stale L, UNKNOWN orders, fills in transit), any value is a guess, and
cash may have moved since, so it cannot be rebuilt later. Entries stay blocked (`MISSING_DAY_BASELINE`,
an admission guard) for that day; the engine re-verifies at the next midnight (no operator override yet). Exits continue: the stop
compares against B_entry, which does not depend on D or E0.

## B.5 What the mock does not prove, and how to verify it before LIVE
| Not proven by the mock | Verification before LIVE |
|---|---|
| Orderbook precision (encodings, snapshot vs delta, sub-cent) | contract tests against recorded official responses; parser property tests |
| Real fees and rounding | configurable fee schedule; reconcile against account statements |
| API budgets, rate limits, backoff | token bucket + jittered backoff; fault injection with 429/5xx |
| Authentication | keys in a secrets manager, server side only; rotation runbook |
| Ownership / manual interference | per-order client ids + position reconciliation loop; halt on unexplained deltas |
| Full depth-based loss valuation | independent valuation with haircuts, checked against the fixture L values |
| Fenced worker takeover | single-writer lease with fencing tokens on every write; failover drills |
| Observability | structured audit log, metrics (rejections, unknowns, latency), alerts on halt / unknown / baseline |

**Separation from the browser UI.** The engine runs as a server-side worker that alone holds credentials and
write access. The browser only reads a status snapshot (as this panel reads `snapshot.json`); operator actions
would go through an authenticated, audited control API that the worker validates. The browser never talks to
the exchange. Rollout: shadow mode on real data with writes disabled → reconciliation diff of zero for N days
→ tiny-limit LIVE with manual approval.
