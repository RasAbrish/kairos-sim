import type { EngineState, PlaceOrderCommand, PriceLevel, SubmitAck } from '@kairos/contracts';
import { DEFAULT_CONFIG } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { Engine, ManualClock, MemoryStore, ScriptedExchangeAdapter } from '../../src/index.ts';
import { book, fill, T0, terminal, tick, trade, unknown } from '../helpers/builders.ts';
import { makeEngine } from '../helpers/harness.ts';
import { refBook, seedPosition, seedState } from '../helpers/seeds.ts';

const held = (mode: EngineState['mode'] = 'LIVE') =>
  seedState({
    mode,
    positions: [
      seedPosition({
        ticker: 'A',
        owned: 6,
        costCents: 480,
        feesCents: 6,
        stopRef: { proceedsCents: 474, qty: 6 },
        entryBookId: 'bk-e',
      }),
    ],
    books: [refBook('bk-e', 'A')],
  });
const tB = T0 + 30_000;
const yesBook = (at: number, yes: PriceLevel[]) => book({ at, yes, no: [[21, 10]] });

describe('exit cycle (05 §5.4)', () => {
  it('R-SIG-07 selling everything closes the position and starts the ticker cooldown', async () => {
    const h = await makeEngine({ seed: held() });
    await h.run([
      yesBook(tB, [[78, 10]]),
      fill({ orderId: 'ord-000001', side: 'SELL', qty: 6, price: 77, fee: 6, at: tB + 100 }),
      terminal('ord-000001', 6, tB + 200),
    ]);
    const s = h.state();
    expect(s.positions.A).toMatchObject({
      ownedQty: 0,
      exit: { state: 'CLOSED', soldQty: 6, activeSellIntentId: null },
    });
    expect(s.signals.A).toMatchObject({ phase: 'COOLDOWN', cooldownUntilMs: tB + 100 + 60_000 });
    expect(h.codes()).toEqual(expect.arrayContaining(['POSITION_CLOSED', 'COOLDOWN_STARTED']));
    expect(s.ledger.cashCents).toBe(50_000 + 6 * 77 - 6);
    // a later book on a closed position does nothing
    await h.run([yesBook(tB + 1_000, [[60, 10]])]);
    expect(h.places()).toHaveLength(1);
  });

  it('R-EXT-08 an UNKNOWN sell blocks further sells; a reconciled TERMINAL moves it to RETRY_WAIT', async () => {
    const h = await makeEngine({ seed: held() });
    await h.run([yesBook(tB, [[78, 10]]), unknown('ord-000001', tB + 100), yesBook(tB + 500, [[70, 10]])]);
    expect(h.state().positions.A?.exit.state).toBe('SELL_UNKNOWN');
    expect(h.places()).toHaveLength(1);
    expect(h.adapter.reconcileLog).toHaveLength(1);
    expect(h.audit().at(-1)).toMatchObject({ kind: 'BLOCK', code: 'EXIT_SELL_UNKNOWN' });

    await h.run([terminal('ord-000001', 0, tB + 1_000), yesBook(tB + 3_000, [[70, 10]])]);
    expect(h.places().map((c) => [c.side, c.qty, c.limitPriceCents])).toEqual([
      ['SELL', 6, 76],
      ['SELL', 6, 68],
    ]);
  });

  it('R-EXT-07 a TICK makes a due retry fire against the latest still-fresh book', async () => {
    const h = await makeEngine({ seed: held() });
    await h.run([
      yesBook(tB, [[78, 10]]),
      terminal('ord-000001', 0, tB + 200),
      yesBook(tB + 1_500, [[77, 10]]), // too early: EXIT_RETRY_WAIT
      tick(tB + 2_100), // 2100 − 200 = 1900 ms < 2000 ms since terminal → not due, nothing
      tick(tB + 2_200), // due and latest book (600 ms old) fresh → SELL 6 @75
      tick(tB + 5_000), // in flight: nothing more
    ]);
    expect(h.places().map((c) => [c.qty, c.limitPriceCents, c.issuedAtMs])).toEqual([
      [6, 76, tB],
      [6, 75, tB + 2_200],
    ]);
  });

  it('R-EXT-07 a due TICK with only a stale latest book does not sell', async () => {
    const h = await makeEngine({ seed: held() });
    await h.run([yesBook(tB, [[78, 10]]), terminal('ord-000001', 0, tB + 200), tick(tB + 10_000)]);
    expect(h.places()).toHaveLength(1);
    expect(h.state().positions.A?.exit.state).toBe('RETRY_WAIT');
  });

  it.each(['STOPPING', 'OFF', 'DEMO'] as const)(
    'R-MOD-03/04/05 %s: the stop latches but MODE_BLOCKS_SELL',
    async (mode) => {
      const h = await makeEngine({ seed: held(mode) });
      await h.run([yesBook(tB, [[78, 10]])]);
      expect(h.adapter.writeLog).toEqual([]);
      expect(h.state().positions.A?.exit).toMatchObject({ state: 'LATCHED', latchedAtMs: tB });
      expect(h.codes()).toEqual(['STOP_TRIGGERED', 'MODE_BLOCKS_SELL']);
    },
  );

  it('R-EXT-04 the latch survives later books that are above the stop', async () => {
    const h = await makeEngine({ seed: held('STOPPING') });
    await h.run([yesBook(tB, [[78, 10]]), yesBook(tB + 1_000, [[90, 10]])]);
    expect(h.state().positions.A?.exit.latchedAtMs).toBe(tB);
    expect(h.codes().slice(-2)).toEqual(['EXIT_LATCH_HELD', 'MODE_BLOCKS_SELL']);
  });

  it('A19 a rejected SELL ack waits for a retry; a SELL submit that throws becomes SELL_UNKNOWN', async () => {
    const rejected = await makeEngine({
      seed: held(),
      script: { defaultBehavior: 'NONE', rules: [{ match: { side: 'SELL' }, ack: { accepted: false }, then: [] }] },
    });
    await rejected.run([yesBook(tB, [[78, 10]])]);
    expect(rejected.state().positions.A?.exit).toMatchObject({ state: 'RETRY_WAIT', lastSellTerminalAtMs: tB });

    class Failing extends ScriptedExchangeAdapter {
      override async submit(cmd: PlaceOrderCommand): Promise<SubmitAck> {
        await super.submit(cmd);
        throw new Error('timeout');
      }
    }
    const clock = new ManualClock(tB);
    const adapter = new Failing();
    const engine = await Engine.create({
      config: DEFAULT_CONFIG,
      clock,
      adapter,
      store: new MemoryStore(),
      initialState: held(),
    });
    await engine.handle(yesBook(tB, [[78, 10]]));
    clock.set(tB + 500);
    await engine.handle(yesBook(tB + 500, [[70, 10]]));
    expect(engine.getState().positions.A?.exit.state).toBe('SELL_UNKNOWN');
    expect(adapter.writeLog).toHaveLength(1);
    expect(adapter.reconcileLog).toHaveLength(1);
  });

  it('R-EXT-02 equality after a partial sale: 4 owned into 79×4 gives 316/4 = 474/6, no trigger', async () => {
    const seed = seedState({
      positions: [
        seedPosition({
          ticker: 'A',
          owned: 4,
          entryQty: 6,
          costCents: 480,
          feesCents: 6,
          stopRef: { proceedsCents: 474, qty: 6 },
        }),
      ],
    });
    const h = await makeEngine({ seed });
    await h.run([yesBook(tB, [[79, 4]])]);
    expect(h.codes()).toEqual(['STOP_NOT_TRIGGERED']);
    await h.run([trade({ price: 50, at: tB + 100 })]); // trades never trigger exits
    expect(h.adapter.writeLog).toEqual([]);
  });
});
