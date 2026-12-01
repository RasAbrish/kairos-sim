# 06 · Ledger & Risk Math (integer cents, worked examples)

## 6.1 Symbols
| Symbol | Meaning | Changes when |
|---|---|---|
| D | opening cash, frozen for the UTC day | day rollover only |
| E0 | opening equity, frozen for the UTC day | day rollover only |
| C | total cash | fills (buy −, sell +), external flows |
| F | external net allocated flows (today) | external flows |
| L | conservative net liquidation of positions (fixture-supplied) | VALUATION events |
| R | Σ remaining reservations = Σ (maxDebit − consumed) | reserve / fill / release |
| free | C − R | derived |

## 6.2 Limits (D = E0 = 50 000¢)
```
perBuyLimit      = floor(D  × 100 / 10 000) =    500¢
lossHalt         = floor(E0 × 500 / 10 000) =  2 500¢   (loss ≥ 2 500 halts)
totalExposureCap = floor(E0 × 2000/ 10 000) = 10 000¢
perGameCap       = floor(E0 × 200 / 10 000) =  1 000¢
dailyGrossBuyCap = 100 × perBuyLimit        = 50 000¢   (assumption Q1)
maxDebitPerContract = buyLimitCap + fee = 80 + 1 = 81¢
```

## 6.3 Sizing (`core/sizing.ts`)
```
askLevels      = noBids.map(([p,q]) => [100 − p, q]).filter(ask ≤ 80)     // eligible
if askLevels empty → SKIP (best ask > 80 ⇒ ASK_ABOVE_CAP, no levels ⇒ NO_ASK_DEPTH)
askDepth       = Σ q of askLevels
budget_i       = [perBuyLimit, free, dailyCap − grossSpend, totalCap − totalExposure, gameCap − gameExposure(gameId)]
qCapital       = min_i floor(budget_i / 81)             → if 0: SIZE_ZERO_<binding constraint>
q              = min(qCapital, askDepth)
band           = max(1, bestYesBid − 2)
sellDepth      = Σ qty of yesBids with price ≥ band      (bestYesBid absent ⇒ 0)
if sellDepth < q → SKIP INSUFFICIENT_SELL_DEPTH          (never shrink q to pass)
maxDebit       = q × 81
```
**Binding-constraint reporting:** when `qCapital = 0`, report the first budget (in the order above) whose
`floor(budget/81) = 0` — deterministic and testable.

### Worked example (T2-01)
```
noBids [[20,10]] → ask 80 ×10 (eligible)       yesBids [[79,10]] → band 77, sellDepth 10
budgets: 500, 50 000, 50 000, 10 000, 1 000 → floor(500/81) = 6
q = min(6, 10) = 6 ; sellDepth 10 ≥ 6 ✔ ; maxDebit = 486
stopRef = proceeds([[79,10]], 6) = 474, qty 6  → B_entry = 79¢
```

## 6.4 Reservation lifecycle (one buy intent)
| Step | C | R | free | count | pending slots | grossSpend |
|---|---|---|---|---|---|---|
| reserve q=6 | 50 000 | 486 | 49 514 | 0 | 1 | 0 |
| fill 2 @80 fee 2 (=162) | 49 838 | 324 | 49 514 | 1 | 0 | 162 |
| fill 1 @80 fee 1 (=81) | 49 757 | 243 | 49 514 | 1 | 0 | 243 |
| TERMINAL cumulative 3 | 49 757 | 0 | 49 757 | 1 | 0 | 243 |

Note `free` does not move on fills (cash debit and reservation consumption cancel) — reservations
encumber, they do not debit twice (R-LED-06).

Zero-fill path: `TERMINAL cumulative 0` → R 486 → 0, pending slots 1 → 0, count unchanged, cooldown starts.

UNKNOWN path: nothing moves. R stays 486, slot stays held, contract blocked.

Terminal-before-fill path: `TERMINAL cumulative 2` with 0 verified → release `(6−2)×81 = 324`, keep 162 until
the in-transit fill arrives; on fill (actual cost 162) → R 0 → CLOSED. If actual cost < kept allowance, the
difference is released on close.

## 6.5 Exposure (R-LED-05)
```
positionExposure(p) = remainingCost(p) + remainingFees(p)
remainingCost(p)    = ceil(entryCostCents × ownedQty / entryQty)     // conservative rounding up
remainingFees(p)    = ceil(entryFeesCents × ownedQty / entryQty)
pendingExposure     = Σ over open BUY reservations of (maxDebit − consumed)   // consumed part is already in a position
total               = Σ positionExposure + pendingExposure
game[g]             = same, filtered by gameId
```
Exposure is cost-based, never mark-to-market. Sales reduce exposure but never refund `grossBuySpend` or count.

## 6.6 Daily loss & halt (R-LED-07)
```
loss = max(0, E0 + F − C − L)
halt ⇔ loss ≥ lossHalt   (equality triggers)
```
| Case | E0 | F | C | L | loss | halt? |
|---|---|---|---|---|---|---|
| T6-07 | 50 000 | 0 | 40 000 | 7 500 | 2 500 | ✅ equality |
| T6-08 | 50 000 | 0 | 40 000 | 7 600 | 2 400 | ❌ |
| T6-09 (+$100 allocation) | 50 000 | 10 000 | 50 000 | 7 500 | 2 500 | ✅ deposit can't hide loss |

Valuation freshness assumption: L must satisfy `now − asOfMs ≤ maxBookAgeMs`; otherwise the halt check is
skipped and audited (never treat missing L as 0, which would overstate loss, nor as full value).

## 6.7 Day attribution (rollover — see notes/B)
- Count and gross spend are attributed to the UTC day of the fill's `executedAtMs`.
- An order is counted at most once ever, on the day of its first positive fill.
- At UTC midnight: new D = C (cash; reservations don't debit), new E0 = C + L (requires fresh L and no
  UNKNOWN orders) else `day.status = MISSING` → entries blocked (`MISSING_DAY_BASELINE`), exits continue.
- Rollover implementation is **optional**; the written trace is required.
