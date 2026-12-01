# Note A · Requirement review

> **TODO (candidate):** the brief asks for contradictions in the *attached Scenario 1 PDF*. That PDF is not in
> this repository (only the assessment brief is, in `blueprint/source/`), so §A.1 cannot be filled with honest
> quotes yet. Add it as `blueprint/source/scenario-1.pdf`, then fill one row per contradiction. Until then this
> note covers what can be checked: the brief's own numbers (§A.2). The exercise uses page 2's profile regardless.

## A.1 Contradictions in the source Scenario 1 PDF (TODO)
| # | Source location | Quoted amount / formula | Why it is inconsistent | Corrected arithmetic (page-2 profile) |
|---|---|---|---|---|
| 1 | TODO | TODO | TODO | e.g. 1 % × $500 = $5.00 (500¢) |

Checks to run on the source when it is available: every "% of D / E0" example against $500 (1 % = $5,
2 % = $10, 5 % = $25, 20 % = $100); fee-inclusive vs fee-exclusive debits (6 × 80¢ = $4.80 vs $4.86 with fees);
"≥" vs ">" for the loss halt; dollar examples off the 1¢ grid or above the 80¢ cap.

## A.2 Findings in the assessment brief itself (verified)
1. **Note B's example amounts cannot occur as one mock order.** At the 80¢ cap + 1¢ fee, the $5.00 budget
   allows at most ⌊500 / 81⌋ = **6** contracts, so the real maximum reserved debit is **$4.86**, not $5.00. A fill
   costs q × (price + 1¢): exactly $2.00 needs q = 4 (@49¢) or 5 (@39¢); exactly $3.00 needs q = 4, 5 or 6 (@74¢,
   59¢, 49¢). Together that is **≥ 8 contracts > 6**. Note B therefore uses the brief's dollars as stated.
2. **The daily gross-spend limit has no number.** Page 2 says "remaining gross daily spending" but defines no cap.
   Implemented default (A4): 100 × $5.00 = $500 = D. With standard $4.86 buys, 100 × 486¢ = 48 600¢, so this cap
   can never bind before the 100-order quota does. (Q1)
3. **Consistent, checked:** T2 sizing 6 × 80¢ + 6¢ = 486¢ ≤ 500¢ (7 contracts = 567¢); stop 6 × 79¢ = 474¢.
   T6: 500 + 0 − 400 − 75 = **$25.00** = 5 % of E0, so equality halts; with L = $76 the loss is $24.00, no halt;
   with a $100 allocation, 500 + 100 − 500 − 75 = $25.00, still a halt. Per-game cap $10 holds two standard
   buys (972¢) but not three (1 458¢); 20 slots × 486¢ = 9 720¢ fits the $100 total cap.

## A.3 Questions for the owner before a real implementation
1. **Daily spend (Q1):** what is the gross daily buy-spend cap, and is it fee-inclusive?
2. **Baseline (Q2, Q3):** is D the opening *total* cash or *free* cash net of carried reservations? Does a fill
   executed before midnight but received after count against the closed day?
3. **Halt release (Q6):** can an operator ever clear RISK_HALTED (with what approval and audit), or only a new day?
4. **Valuation (Q4):** which source and maximum age define L, and with what depth and haircut?
5. **STOP (Q5):** must STOP also cancel resting exit SELLs, and what ends STOPPING? (Implemented: cancel all, A28.)
6. **Ownership (Q8):** how are bot-owned contracts told apart from manual trades in the same account?
