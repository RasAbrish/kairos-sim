# 07 · Tech Stack (with the "why" — the brief requires library purposes to be explained)

Install the **latest stable** versions at implementation time and commit `pnpm-lock.yaml`.
Record exact resolved versions in README → "Runtime & versions".

## Runtime & tooling
| Tool                                                                                | Purpose                                                           | Why this one                                                                              |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Node.js 24 LTS** (`.nvmrc`, `engines`)                                            | runtime                                                           | current LTS; native `fs/promises`, stable test perf                                       |
| **pnpm** workspaces                                                                 | monorepo (contracts / engine / replay / panel)                    | strict deps, fast, one lockfile                                                           |
| **TypeScript** (strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`) | correctness                                                       | catches money/qty mistakes at compile time                                                |
| **tsx**                                                                             | run the replay CLI without a build step                           | zero-config                                                                               |
| **Vitest**                                                                          | tests for engine and panel                                        | fast, TS-native, `it.each` tables for AC rows, `it.fails` for the gate mutation check     |
| **@vitest/coverage-v8**                                                             | coverage report                                                   | show core/ coverage ≥ 90%                                                                 |
| **fast-check** (optional)                                                           | property tests: "free cash never negative", "count+pending ≤ 100" | cheap extra confidence on invariants                                                      |
| **Biome**                                                                           | lint + format                                                     | one tool, fast; custom rule/grep to ban `fetch`/`http`/`Math.random`/`Date.now` in engine |

## Engine & contracts
| Library | Purpose | Notes |
|---|---|---|
| **zod** | validate fixtures, adapter scripts, `state.json`, `snapshot.json` at I/O boundaries | core trusts typed data; boundaries never do |
| *(own code)* `AdmissionGate` | serial async mutex | ~25 lines, explainable; `async-mutex` acceptable if disclosed |
| *(none)* | money math | plain integers; no decimal library needed because everything is integer cents |

## Panel (read-only, 5 points — keep it to one screen)
| Library | Purpose | Why |
|---|---|---|
| **React 19 + Vite** | required by brief | — |
| **Tailwind CSS v4** (`@tailwindcss/vite`) | styling via design tokens from chosen `DESIGN.md` | tokens → CSS variables |
| **shadcn/ui** | Card, Badge, Alert, Progress, Table, Tabs, Tooltip, Separator, Skeleton | copy-in components, no runtime lock-in, accessible (Radix) |
| **TanStack Query v5** | load `/snapshot.json` (status, error, refetch on window focus) | handles loading/error states cleanly; `staleTime: Infinity` |
| **TanStack Table v8** | Positions, Open intents, Audit trace tables (sort, filter by code/ticker, pagination) | headless → styled with shadcn `Table` |
| **lucide-react** | icons | shadcn default |
| **@testing-library/react** + Vitest (jsdom) | 1–2 smoke tests: renders mode, quota "37 / 100", reasons | proves panel binds the contract |

What we deliberately do **not** use: Redux/Zustand (no client state), React Router (one page),
charts (not asked), any HTTP server, any DB, any exchange SDK.

## Root scripts (`package.json`)
```jsonc
{
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "coverage": "vitest run --coverage",
    "typecheck": "tsc -b",
    "lint": "biome check .",
    "replay": "tsx apps/replay/src/cli.ts",
    "replay:demo": "tsx apps/replay/src/cli.ts fixtures/scenarios/representative-day.json --out out/representative --to-panel",
    "panel": "pnpm --filter panel dev",
    "panel:build": "pnpm --filter panel build",
    "check:no-network": "node scripts/check-no-network.mjs"
  },
  "engines": { "node": ">=24" }
}
```
