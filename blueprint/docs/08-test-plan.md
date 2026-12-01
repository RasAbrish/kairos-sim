# 08 · Test Plan

## Layers
| Layer | Location | What |
|---|---|---|
| Unit (pure core) | `packages/engine/test/unit/*.test.ts` | `book.proceeds`, ask derivation, sizing, exposure, loss, modes matrix, hygiene |
| Acceptance (public groups) | `packages/engine/test/t1…t6-*.test.ts` | every AC row in `02-acceptance-criteria.md`, 1 AC = 1 `it` |
| Invariants | `test/helpers/invariants.ts` | `assertInvariants(state)` after every `handle` (wired in the test harness) |
| Property (optional) | `test/property/*.test.ts` | random event streams never violate invariants |
| Determinism | `test/determinism.test.ts` | replay representative scenario twice → identical SHA-256 of snapshot |
| Persistence | inside T3/T5 | save → load round-trip equals (deep) except restore-pass changes |
| Replay smoke | `apps/replay/test/cli.test.ts` | CLI on representative fixture → exit 0, files exist, zod-valid |
| Panel smoke | `apps/panel/src/**/*.test.tsx` | renders mode badge, "Filled buys 37 / 100", block reasons, stop ref |
| No-network guard | `scripts/check-no-network.mjs` | grep engine/replay sources for `fetch(`, `http`, `https`, `net`, `ws`, `axios` → fail |

## Test harness helpers (`test/helpers/`)
```ts
export const T0 = 1_767_268_800_000;
trade({ ticker='A', gameId='G1', price, at, recvAt=at, seq?, id? })   // auto seq per ticker
book({ ticker='A', gameId='G1', at, yes=[[79,10]], no=[[20,10]], seq?, id? })
fill({ orderId, qty, price=80, fee=qty, at, side='BUY', fillId? })
terminal(orderId, cumulative, at) · unknown(orderId, at) · op('PAUSE', at)
valuation(L, at) · flow(amount, at) · tick(at)
seedState(overrides) → EngineState (valid defaults: LIVE, D=E0=C=50 000)
makeEngine({ seed, script, clock }) → { engine, adapter, clock, store(MemoryStore), run(events) }
run(events): for each → clock.set(e.receivedAtMs); collect commands + audit; assertInvariants
writes(adapter) → adapter.writeLog                 // for mode tests
codes(audit) → audit.map(a => a.code)
```

## Assertion style (example)
```ts
it('T1-01 79→80 produces exactly one IOC buy when guards pass', async () => {
  const h = await makeEngine({ seed: seedState() });
  await h.run([ trade({ price: 79, at: T0 + 1000 }), book({ at: T0 + 4500 }), trade({ price: 80, at: T0 + 5000 }) ]);

  expect(h.adapter.writeLog).toEqual([
    expect.objectContaining({ type: 'PLACE_ORDER', side: 'BUY', tif: 'IOC', limitPriceCents: 80, qty: 6, ledger: 'PRODUCTION' }),
  ]);
  const s = h.engine.getState();
  expect(Object.values(s.ledger.reservations)).toEqual([expect.objectContaining({ maxDebitCents: 486, consumedCents: 0, holdsEntrySlot: true })]);
  expect(s.signals.A.phase).toBe('CONSUMED');
  expect(h.codes()).toEqual(expect.arrayContaining(['ARMED', 'CROSSING', 'ADMITTED', 'DISPATCHED']));
});
```

## Concurrency test recipe (T4-01)
```ts
const h = await makeEngine({ seed: seedState({ day: { filledBuysToday: 99 } }), script: { deferSubmit: true } });
await h.run([...armA, ...armB, bookA, bookB]);          // both armed, fresh books
const p = Promise.all([h.engine.handle(crossA), h.engine.handle(crossB)]);
await flushMicrotasks();                                 // both handlers are now inside/at the gate
h.adapter.releaseAll();                                  // resolve deferred submits
await p;
expect(h.adapter.writeLog.filter(isPlaceBuy)).toHaveLength(1);
expect(h.codes()).toContain('DAILY_BUY_QUOTA');
```
Plus `T4-02` runs the same with `gate: new NoopGate()` and is marked `it.fails` — proves the test detects the race.

## Coverage target
`packages/engine/src/core/**` ≥ 90% lines/branches. UI coverage not targeted.
