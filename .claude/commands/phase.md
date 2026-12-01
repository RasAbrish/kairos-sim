---
description: Implement one phase (P0–P8) of the Kairos sim plan and stop when it's green
argument-hint: P0|P1|P2|P3|P4|P5|P6|P7|P8
---
Implement phase $ARGUMENTS exactly as described in `blueprint/docs/09-implementation-plan.md` and the matching
section of `prompts/00-KICKOFF.md`. Follow CLAUDE.md's hard rules.

Steps:
1. Re-read the requirement IDs and AC rows this phase covers.
2. Implement them. Each AC gets its own `it('<AC-id> …')` and each requirement branch gets a `// R-…` comment.
3. Run `pnpm typecheck && pnpm lint && pnpm test && pnpm check:no-network`.
4. If anything is red, fix it without weakening assertions. If you can't fix it, mark it `it.fails` with a reason.
5. Append the phase to `docs/TIME-LOG.md` and print a table of AC → pass/fail for this phase.
6. Stop. Don't start the next phase.
