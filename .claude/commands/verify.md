---
description: Run the full safety check and report against the acceptance criteria
---
1. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm check:no-network`, `pnpm replay:demo` and `pnpm panel:build`.
2. Grep `packages/` and `apps/replay` for `Date.now(`, `Math.random(`, `setTimeout(`, `fetch(` and `parseFloat(`. Report each hit.
3. Print a table with every AC id from `blueprint/docs/02-acceptance-criteria.md` → ✅ / ⚠ / ❌ and the test file.
4. Check `out/representative/snapshot.json` against the scenario's `expected` block.
5. List anything in `blueprint/SUBMISSION-CHECKLIST.md` that isn't done yet. Don't change code in this command.
