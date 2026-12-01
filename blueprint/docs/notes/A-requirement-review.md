# Note A · Requirement Review  (TEMPLATE — fill from the source Scenario 1 PDF)

> ⚠ The source "Scenario 1" PDF referenced by the brief was **not** in this blueprint's inputs. Before
> writing this note, add it to `blueprint/source/scenario-1.pdf`, then for each contradiction fill one row.
> Keep Notes A + B ≤ 2 pages combined. This exercise uses page 2's mock profile regardless.

## A.1 Numerical contradictions found
| #   | Source location (page/section) | Quoted amount / formula | Why it's inconsistent        | Corrected arithmetic     |
| --- | ------------------------------ | ----------------------- | ---------------------------- | ------------------------ |
| 1   | p? §?                          | "…"                     | e.g. "1% of $X stated as $Y" | 1% × $500 = $5.00 (500¢) |
| 2   |                                |                         |                              |                          |
| 3   |                                |                         |                              |                          |

Checks to run against the source (each one is a common source of contradictions):
- [ ] Every "% of D / E0" example: recompute with the stated base (1% → $5, 5% → $25, 20% → $100, 2% → $10 at $500).
- [ ] Per-game cap (2% = $10) vs per-buy limit (1% = $5): can two buys in the same game fit? (yes, exactly 2 × $5 incl. fees; at 81¢/contract only 6+6 = 972¢).
- [ ] Total cap (20% = $100) vs 20 slots × $5 = $100 — consistent only if every slot is ≤ $5 incl. fees.
- [ ] 100 buys/day × $5 = $500 = 100% of D — implies the daily spend cap is not binding (Q1).
- [ ] Fee-inclusive debits: does any example omit fees (e.g. 6 × 80¢ = $4.80 vs $4.86 with fees)?
- [ ] Loss halt equality: "≥" vs ">" wording.
- [ ] Any dollar example inconsistent with the 1¢ grid / 80¢ cap (e.g. a $2.00 fee-inclusive fill is not reachable with 81¢ per contract).
- [ ] Implementation payments/milestones: ignore for the exercise (brief says they're not candidate terms).

## A.2 Questions for the owner before a real implementation
(Use `docs/11-assumptions-and-open-questions.md` Q1–Q8 — pick the 4–5 that matter most.)
