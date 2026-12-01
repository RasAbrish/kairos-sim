# Note A · Requirement review

**Scope.** The brief asks for contradictions in "the attached Scenario 1 PDF". Only the assessment brief itself
(`blueprint/source/Kairos_Developer_Assessment_Candidate.pdf`, 5 pages) was supplied; no separate Scenario 1
background PDF was received. I therefore cannot quote it, and I do not guess at its contents. This note reviews
the brief's own numbers against its page-2 profile (which governs the exercise either way), and the first
question for the owner is to supply the background PDF.

## A.1 Numerical inconsistencies in the brief
1. **Note B's "$5 original maximum" cannot be reserved.** Max buy debit is 1 % × $500 = $5.00, but quantities are
   whole contracts reserved at the 80¢ cap + 1¢ fee = 81¢: ⌊500 / 81⌋ = **6** contracts, so the largest real
   reservation is **$4.86** (14¢ of the budget is always unusable).
2. **Its $2 + $3 fill split cannot occur in one order.** A fill costs q × (price + 1¢) at price ≤ 80¢. Exactly
   $2.00 needs q = 4 (@49¢) or 5 (@39¢); exactly $3.00 needs q = 4, 5 or 6 (@74¢, 59¢, 49¢). Together that is
   **≥ 8 contracts**, more than the 6 the order can hold.
3. **The "$3 remaining reservation" is $2.86 under the mock.** After a $2.00 fill against a 486¢ reservation,
   486 − 200 = **286¢** remain. Note B keeps the brief's dollars because the ledger mechanics are unchanged.
4. **The day-2 limit change has no effect on order size.** New D = $498.00 gives a 1 % limit of $4.98, but
   ⌊498 / 81⌋ = 6, the same as day 1; at 81¢ per contract, D must fall below $486.00 before the size drops to 5.
5. **"Remaining gross daily spending" has no number.** Page 2 names the constraint but no cap. Implemented
   default (A4): 100 × $5.00 = $500 = D. With standard $4.86 buys, 100 × 486¢ = 48 600¢ < 50 000¢, so as
   implemented it can never bind before the 100-order quota.

**Checked and consistent:** T2 sizing 6 × 80¢ + 6¢ = 486¢ ≤ 500¢ (7 contracts = 567¢) and stop reference
6 × 79¢ = 474¢. T6: 500 + 0 − 400 − 75 = **$25.00** = 5 % of E0, so equality halts; L = $76 gives $24.00, no halt;
with a $100 allocation, 500 + 100 − 500 − 75 = $25.00, still a halt. Per-game cap $10 holds two standard buys
(972¢) but not three (1 458¢); 20 slots × 486¢ = 9 720¢ fits the $100 total cap.

## A.2 Questions for the owner before a real implementation
1. **Source:** please send the Scenario 1 background PDF; its dollar examples have not been reviewed.
2. **Daily spend (Q1):** what is the gross daily buy-spend cap, and is it fee-inclusive?
3. **Baseline (Q2, Q3):** is D the opening *total* cash or *free* cash net of carried reservations? Does a fill
   executed before midnight but received after count against the closed day?
4. **Halt release (Q6):** can an operator ever clear RISK_HALTED (with what approval and audit), or only a new day?
5. **Valuation (Q4):** which source and maximum age define L, and with what depth and haircut?
6. **STOP (Q5) and ownership (Q8):** must STOP cancel resting exit SELLs (implemented: yes, A28)? How are
   bot-owned contracts told apart from manual trades in the same account?
