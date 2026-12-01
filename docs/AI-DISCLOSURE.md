# AI & library disclosure

## Tools used
| Tool | What it contributed | How it was validated |
|---|---|---|
| Claude (claude.ai): *candidate to confirm* | The planning pack in `blueprint/`: requirements register, acceptance criteria with worked numbers, architecture and contracts, UI design options, draft of Note B | Numbers re-derived during implementation: every AC is an executable test; Note B and Note A §A.1 arithmetic re-checked by script (found that the brief's $2 + $3 example cannot occur as one 6-contract order) |
| Claude Code (model Claude Opus 5.5) | Implementation of phases P0–P8 from that pack: `packages/contracts` (zod schemas), `packages/engine` (pure core, shell, adapters), `apps/replay`, `apps/panel`, all tests, the docs in `docs/` and this README | 67 AC tests (T1–T6) plus unit, replay and panel tests: 238 pass, 1 intentional `it.fails`; `assertInvariants` after every handled event; T4-02 mutation check (removing the gate produces 2 orders); SHA-256 determinism test; `check:no-network`; core coverage ≥ 90 % branches; panel checked in a browser at 1440×900, 1920×1080 and 375 px |

Decisions the agent made where the spec was silent or inconsistent are listed as assumptions **A17–A31**
in the README (e.g. duplicate-fill audit code, RISK_HALTED before MODE_BLOCKS_BUY, STOP cancels sells,
restore pass keeps terminal-awaiting-fills intents). Each needs the candidate's review.

## What I wrote or changed myself
**TODO (candidate):** list your own work specifically, e.g. which modules you reviewed line by line, what you
changed after review, the final wording of Notes A and B, and anything you re-derived by hand. Do not leave
this section generic: the walkthrough checks ownership.

## Libraries
Each library and its purpose is listed in README → "Runtime & versions". No exchange SDK, HTTP client,
database or analytics library is used; the only network access is `pnpm install`.

## Data
No private employer code, production data, credentials or secrets were given to any tool. All market data
is synthetic fixture data.
