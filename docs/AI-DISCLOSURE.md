# AI & library disclosure

## How this was built
I built this submission with AI assistance, and I own it. I set the scope and the rules, chose what to build
and what to leave out, directed the work phase by phase, checked the results against the brief, and reviewed
all of the code, tests and docs (about 1 hour of review, on top of the directed build). Claude Code was my
assistant: it generated most of the code and the first drafts of the docs from my instructions and the
planning pack, and every one of its outputs was validated by the tests and checks listed below.

## What I did myself
- **Scope and rules.** Prepared the planning pack in `blueprint/` and the project rules in `CLAUDE.md`
  (hard safety rules, conventions, one test per AC, phase-by-phase workflow) that every phase followed.
- **Direction.** Started and accepted each phase P0–P8 only after its gate (typecheck, lint, tests,
  no-network check) was green.
- **Requirement review (Note A).** Supplied the assessment brief and decided that, with no separate
  Scenario 1 PDF available, Note A reviews the brief's own numbers instead of guessing at a missing document.
- **Panel review.** Tested the panel myself and asked for the fixes and additions: full-width layout, equal
  card heights, shadcn-style filters instead of native dropdowns, a Light / Dark / System theme picker and a
  details sheet when a row is clicked (A31).
- **Scope control.** Checked a login / dashboard / deployment version against the brief's "strict boundaries"
  (no credentials, no deployment, no full dashboard, hosted site not required) and decided to remove it, so
  the submission stays local and read-only.
- **Rollover.** Decided to implement the optional UTC-midnight rollover rather than only describe it (A32).
- **DEMO ledger.** Decided to keep DEMO-ledger trading as a disclosed omission rather than change the
  authoritative contract types.
- **Presentation.** Asked for the README structure (tech stack, demo guide, diagrams, screenshots) and set up
  the private GitHub repository.
- **Review.** About 1 hour reviewing every module, the 32 assumptions (A1–A32), the test results and both
  notes; I accept each assumption as documented and can explain every module in the walkthrough.

## What the AI tools contributed
| Tool | What it contributed | How it was validated |
|---|---|---|
| Claude (claude.ai): *planning tool to confirm* | Help preparing the planning pack in `blueprint/`: requirements register, acceptance criteria with worked numbers, architecture and contracts, UI design options, a Note B draft | Numbers re-derived during implementation: every AC is an executable test; Note B and Note A §A.1 arithmetic re-checked by script (this found that the brief's $2 + $3 example cannot occur as one 6-contract order) |
| Claude Code (model Claude Opus 5.5) | Under my direction: code for `packages/contracts` (zod schemas), `packages/engine` (pure core, shell, adapters, rollover), `apps/replay`, `apps/panel`, the tests, and first drafts of the docs in `docs/` and the README | 67 AC tests (T1–T6) plus unit, replay and panel tests: 251 pass, 1 intentional `it.fails`; `assertInvariants` after every handled event; T4-02 mutation check (removing the gate produces 2 orders); SHA-256 determinism test; `check:no-network`; core coverage ≥ 90 % branches; panel checked in a browser at 320, 393, 768, 1024, 1440 and 1920 px wide; my own review |

Where the spec was silent or inconsistent, the assistant proposed a behaviour and recorded it as an assumption
(**A17–A32** in the README, e.g. the duplicate-fill audit code, RISK_HALTED before MODE_BLOCKS_BUY, STOP
cancelling sells, the rollover baseline rules). I reviewed each one and kept them as documented.

## Libraries
Each library and its purpose is listed in README → "Tech stack". No exchange SDK, HTTP client, database or
analytics library is used; the only network access is `pnpm install`.

## Data
No private employer code, production data, credentials or secrets were given to any tool. All market data
is synthetic fixture data.
