import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULT_CONFIG } from '@kairos/contracts';
import { describe, expect, it } from 'vitest';
import { Engine, ManualClock, MemoryStore, restoreAfterRestart, ScriptedExchangeAdapter } from '../../src/index.ts';
import { emptyState, T0 } from '../helpers/builders.ts';
import { seedOpenBuy, seedOpenSell, seedPosition, seedState } from '../helpers/seeds.ts';
import { tempJsonStore } from '../helpers/temp-store.ts';

describe('JsonFileStore (atomic tmp + rename, zod-validated)', () => {
  it('R-REC-01 missing file loads as null; a save round-trips byte-for-byte equal state', async () => {
    const store = await tempJsonStore();
    expect(await store.load()).toBeNull();
    const open = seedOpenBuy({ ticker: 'A', plannedQty: 6 });
    const s = seedState({ intents: [open.intent], reservations: [open.reservation], books: [open.book] });
    await store.save(s);
    expect(await store.load()).toEqual(s);
    expect(await readdir(dirname(store.path))).toEqual(['state.json']); // the .tmp was renamed away
  });

  it('a leftover partial .tmp from a crash mid-write is ignored; the last complete file wins', async () => {
    const store = await tempJsonStore();
    await store.save(emptyState());
    await writeFile(`${store.path}.tmp`, '{"schemaVersion": 1, "mode": "LI'); // torn write
    expect(await store.load()).toEqual(emptyState());
  });

  it('fails closed on a corrupt file or a wrong schema version (never starts from a guess)', async () => {
    const store = await tempJsonStore();
    await writeFile(store.path, '{ not json');
    await expect(store.load()).rejects.toThrow(/not valid JSON/);
    await writeFile(store.path, JSON.stringify({ ...emptyState(), schemaVersion: 2 }));
    await expect(store.load()).rejects.toThrow(/invalid engine state: schemaVersion/);
    await writeFile(
      store.path,
      JSON.stringify({ ...emptyState(), ledger: { ...emptyState().ledger, cashCents: 1.5 } }),
    );
    await expect(store.load()).rejects.toThrow(/ledger\.cashCents/);
  });

  it('persists money as integers in plain JSON', async () => {
    const store = await tempJsonStore();
    await store.save(emptyState());
    const text = await readFile(store.path, 'utf8');
    expect(text).toContain('"cashCents": 50000');
  });
});

describe('restore pass (R-REC-02, R-REC-03)', () => {
  it('marks PENDING_SUBMIT / SUBMITTED / UNKNOWN intents UNKNOWN; leaves TERMINAL_AWAITING_FILLS and CLOSED', () => {
    const pending = seedOpenBuy({ ticker: 'A', plannedQty: 6, status: 'PENDING_SUBMIT' });
    const submitted = seedOpenBuy({ ticker: 'B', plannedQty: 6, status: 'SUBMITTED' });
    const awaiting = seedOpenBuy({ ticker: 'C', plannedQty: 6, status: 'TERMINAL_AWAITING_FILLS' });
    const s = seedState({
      intents: [pending.intent, submitted.intent, awaiting.intent],
      reservations: [pending.reservation, submitted.reservation, awaiting.reservation],
    });
    const step = restoreAfterRestart(s, T0);
    expect(Object.values(step.state.intents).map((i) => [i.ticker, i.status])).toEqual([
      ['A', 'UNKNOWN'],
      ['B', 'UNKNOWN'],
      ['C', 'TERMINAL_AWAITING_FILLS'],
    ]);
    expect(step.commands.map((c) => c.type)).toEqual(['RECONCILE_ORDER', 'RECONCILE_ORDER']);
    expect(step.state.ledger.reservations).toEqual(s.ledger.reservations);
    expect(step.state.recovery).toEqual({ resumeRequired: true, reason: 'restart: 2 open order(s) marked UNKNOWN' });
  });

  it('A12 a restart with nothing open still requires RESUME; risk halt and mode are restored verbatim', () => {
    const halted = { ...seedState({ mode: 'EXIT_ONLY' }), riskHalt: { halted: true, atMs: T0, lossCents: 2_500 } };
    const step = restoreAfterRestart(halted, T0 + 1);
    expect(step.state.recovery.resumeRequired).toBe(true);
    expect(step.state.riskHalt).toEqual(halted.riskHalt);
    expect(step.state.mode).toBe('EXIT_ONLY');
    expect(step.commands).toEqual([]);
  });

  it('R-EXT-08 an in-flight SELL found on restart puts its position in SELL_UNKNOWN', () => {
    const sell = seedOpenSell({ ticker: 'A', qty: 6, limitPriceCents: 76 });
    const position = seedPosition({ ticker: 'A', owned: 6, costCents: 480, feesCents: 6 });
    const s = seedState({
      intents: [sell],
      positions: [
        {
          ...position,
          exit: { ...position.exit, state: 'SELL_PENDING', latchedAtMs: T0, activeSellIntentId: sell.intentId },
        },
      ],
    });
    expect(restoreAfterRestart(s, T0).state.positions.A?.exit.state).toBe('SELL_UNKNOWN');
  });

  it('Engine.load with nothing saved throws instead of inventing a state', async () => {
    const deps = {
      config: DEFAULT_CONFIG,
      clock: new ManualClock(T0),
      adapter: new ScriptedExchangeAdapter(),
      store: new MemoryStore(),
    };
    await expect(Engine.load(deps)).rejects.toThrow(/no saved state/);
  });
});
