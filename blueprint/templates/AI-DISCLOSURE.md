# AI & Library Disclosure

## Tools used
| Tool | What it contributed | How I validated it |
|---|---|---|
| Claude (claude.ai) | Planning pack: requirements register, acceptance criteria with worked numbers, architecture/contracts, UI design options, draft of Note B | Re-derived every number in the ACs and Note B by hand; changed <…> |
| Claude Code | Implementation of <modules> from that spec | Every AC is an executable test; reviewed each module line by line; mutation check on the admission gate (T4-02); determinism test |
| <other> | | |

## What I wrote or changed myself
<be specific: e.g. sizing binding-constraint order, restore pass, Note A, final wording of Note B>

## Things I can explain in the walkthrough
Every module in `packages/engine/src/**`. Key ones: `core/sizing.ts`, `core/exit.ts`, `shell/admission-gate.ts`,
`adapters/json-file-store.ts` (restore pass).

No private employer code, production data or secrets were given to any tool.
