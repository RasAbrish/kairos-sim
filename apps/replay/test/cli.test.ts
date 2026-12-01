import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineStateSchema, SnapshotSchema } from '@kairos/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { loadFixture } from '../src/cli.ts';
import { runScenario } from '../src/runner.ts';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const FIXTURE = join(ROOT, 'fixtures/scenarios/representative-day.json');
const ROLLOVER = join(ROOT, 'fixtures/scenarios/rollover-day.json');
const TSX = createRequire(import.meta.url).resolve('tsx/cli');
const dirs: string[] = [];

afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), 'kairos-replay-'));
  dirs.push(d);
  return d;
}

/** Run the real CLI in a child process (no network: it only reads/writes local files). */
function cli(args: string[]) {
  const r = spawnSync(process.execPath, [TSX, join(ROOT, 'apps/replay/src/cli.ts'), ...args, '--quiet'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const sha256 = async (path: string) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
const readJson = async (path: string): Promise<unknown> => JSON.parse(await readFile(path, 'utf8'));

interface Expected {
  mode: string;
  cashCents: number;
  reservedCents: number;
  filledBuysToday: number;
  grossBuySpendCents: number;
  positions: Record<
    string,
    { ownedQty: number; stopRef: { proceedsCents: number; qty: number }; exitState: string; soldQty: number }
  >;
  placeOrders: Array<[string, number, number]>;
  exposureTotalCents: number;
  dailyLossCents: number;
}

describe('replay CLI (R-DEL-01, 04 §4.5–4.6)', () => {
  it('R-DEL-01 exits 0 and writes zod-valid snapshot.json, trace.jsonl, commands.json, state.json', async () => {
    const out = await tempDir();
    const r = cli([FIXTURE, '--out', out]);
    expect(r.stderr).toBe('');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('replay ok');
    SnapshotSchema.parse(await readJson(join(out, 'snapshot.json')));
    EngineStateSchema.parse(await readJson(join(out, 'state.json')));
    const trace = (await readFile(join(out, 'trace.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(trace.length).toBeGreaterThan(13); // 13 fixture events + scripted fills/outcomes
    expect(trace.every((t: { t: number; audit: unknown[] }) => Number.isInteger(t.t) && Array.isArray(t.audit))).toBe(
      true,
    );
    expect(await readJson(join(out, 'commands.json'))).toHaveLength(4); // 3 PLACE_ORDER + 1 read-only RECONCILE
  });

  it.each([
    ['representative day', FIXTURE],
    ['rollover day (06 §6.7, Note B)', ROLLOVER],
  ])("%s matches the scenario's hand-derived `expected` block", async (_name, fixture) => {
    const { scenario, script } = await loadFixture(fixture);
    const e = scenario.expected as unknown as Expected;
    const { snapshot: s, state, commands } = await runScenario(scenario, script);

    expect(s.mode).toBe(e.mode);
    expect(s.cash.cashCents).toBe(e.cashCents);
    expect(s.cash.reservedCents).toBe(e.reservedCents);
    expect(s.quota.filledBuysToday).toBe(e.filledBuysToday);
    expect(s.cash.grossBuySpendTodayCents).toBe(e.grossBuySpendCents);
    expect(s.exposure.totalCents).toBe(e.exposureTotalCents);
    expect(s.loss.dailyLossCents).toBe(e.dailyLossCents);
    for (const [ticker, p] of Object.entries(e.positions)) {
      expect(state.positions[ticker]).toMatchObject({
        ownedQty: p.ownedQty,
        stopRef: p.stopRef,
        exit: { state: p.exitState, soldQty: p.soldQty },
      });
    }
    const places = commands.flatMap((c) => (c.type === 'PLACE_ORDER' ? [[c.side, c.qty, c.limitPriceCents]] : []));
    expect(places).toEqual(e.placeOrders);
    expect(commands.every((c) => c.type === 'RECONCILE_ORDER' || c.ledger === 'PRODUCTION')).toBe(true);
  });

  it('exports the representative trace the brief asks for (reasons for every non-action)', async () => {
    const { scenario, script } = await loadFixture(FIXTURE);
    const { snapshot: s } = await runScenario(scenario, script);
    const codes = s.audit.map((a) => a.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'STARTUP_HIGH',
        'ASK_ABOVE_CAP',
        'COOLDOWN_STARTED',
        'STOP_NOT_TRIGGERED',
        'STOP_TRIGGERED',
        'EXIT_LATCH_HELD',
        'EXIT_RETRY_WAIT',
        'DUPLICATE_EVENT',
        'EXIT_SELL_UNKNOWN',
        'MODE_CHANGED',
      ]),
    );
    expect(s.entryBlockReasons.map((r) => [r.scope, r.ticker ?? null, r.code])).toEqual([
      ['GLOBAL', null, 'MODE_BLOCKS_BUY'],
      ['TICKER', 'KXA', 'UNKNOWN_ORDER_ON_CONTRACT'],
      ['TICKER', 'KXB', 'COOLDOWN_ACTIVE'],
    ]);
    expect(s.positions).toEqual([
      expect.objectContaining({
        ticker: 'KXA',
        heldQty: 4,
        stopRef: { proceedsCents: 474, qty: 6, perContractCents: 79 },
        exitState: 'SELL_UNKNOWN',
        soldQty: 2,
      }),
    ]);
    expect(s.positions[0]?.lastMark).toEqual({
      proceedsCents: 340,
      qty: 4,
      perContractCents: 85,
      bookId: 'bk-a-5',
      fresh: false,
    });
  });

  it('is deterministic: two runs produce byte-identical files (same SHA-256)', async () => {
    const [a, b] = [await tempDir(), await tempDir()];
    expect(cli([FIXTURE, '--out', a]).code).toBe(0);
    expect(cli([FIXTURE, '--out', b]).code).toBe(0);
    for (const f of ['snapshot.json', 'trace.jsonl', 'commands.json', 'state.json']) {
      expect(await sha256(join(a, f))).toBe(await sha256(join(b, f)));
    }
  });

  it('--restart-at simulates a process restart: restored from state.json, nothing resent, same outcome', async () => {
    const out = await tempDir();
    const r = cli([FIXTURE, '--out', out, '--restart-at', 'bk-a-5']);
    expect(r.code).toBe(0);
    const s = SnapshotSchema.parse(await readJson(join(out, 'snapshot.json')));
    expect(s.audit.map((a) => a.code)).toContain('RESTORED_FROM_DISK');
    expect(s.recovery.resumeRequired).toBe(true);
    expect(s.commands.filter((c) => c.type === 'PLACE_ORDER')).toHaveLength(3); // no resubmission
    expect(s.cash.cashCents).toBe(49_668);
    expect(s.positions[0]).toMatchObject({ heldQty: 4, exitState: 'SELL_UNKNOWN' });
  });

  it('exit 1 with the zod issue for an invalid fixture', async () => {
    const dir = await tempDir();
    const bad = join(dir, 'bad.json');
    const fixture = (await readJson(FIXTURE)) as { events: Array<Record<string, unknown>> };
    const first = fixture.events[0];
    if (first) first.priceCents = 79.5;
    await writeFile(
      bad,
      JSON.stringify({ ...fixture, adapterScript: join(ROOT, 'fixtures/scripts/representative.json') }),
    );
    const r = cli([bad, '--out', join(dir, 'out')]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/not a valid fixture[\s\S]*events\.0\.priceCents/);
  });
});

describe('rollover replay (06 §6.7)', () => {
  it('closes day 1, verifies day 2 at D = C, and counts the straddling order once, on day 1', async () => {
    const { scenario, script } = await loadFixture(ROLLOVER);
    const { snapshot: s } = await runScenario(scenario, script);
    const roll = s.audit.find((a) => a.code === 'DAY_ROLLOVER');
    expect(roll?.detail).toMatchObject({
      closedUtcDate: '2026-01-01',
      closedFilledBuys: 1,
      closedGrossBuySpendCents: 162,
      utcDate: '2026-01-02',
      status: 'VERIFIED',
      openingCashD: 49_838,
      carriedReservedCents: 324,
    });
    expect(s.cash.openingCashDCents).toBe(49_838);
    expect(s.cash.perBuyLimitCents).toBe(498);
    expect(s.audit.filter((a) => a.code === 'SLOT_CONVERTED').map((a) => a.detail.filledBuysToday)).toEqual([1, 1]);
  });
});
