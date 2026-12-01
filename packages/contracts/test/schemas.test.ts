import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AdapterScriptSchema,
  bps,
  CommandSchema,
  DEFAULT_CONFIG,
  EngineEventSchema,
  type EngineState,
  EngineStateSchema,
  RiskConfigSchema,
  ScenarioSchema,
  SnapshotSchema,
} from '../src/index.ts';

const blueprint = (rel: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../blueprint/${rel}`, import.meta.url), 'utf8'));

const T0 = 1_767_268_800_000;

const validState = (): EngineState => ({
  schemaVersion: 1,
  mode: 'LIVE',
  riskHalt: { halted: false, atMs: null, lossCents: null },
  recovery: { resumeRequired: false, reason: null },
  day: {
    utcDate: '2026-01-01',
    status: 'VERIFIED',
    openingCashD: 50_000,
    openingEquityE0: 50_000,
    filledBuysToday: 0,
    grossBuySpendCents: 0,
  },
  ledger: { cashCents: 50_000, externalNetFlowsCents: 0, valuation: null, reservations: {} },
  intents: {},
  positions: {},
  signals: {},
  books: {},
  latestBookIdByTicker: {},
  streams: { lastTradeSeq: {}, lastBookSeq: {}, seenEventIds: [], appliedFillIds: [] },
  counters: { intent: 0, command: 0, audit: 0 },
});

describe('risk config (page 2 mock profile)', () => {
  it('DEFAULT_CONFIG is schema-valid', () => {
    expect(RiskConfigSchema.parse(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG);
  });

  it('derived limits match 06 §6.2 in integer cents', () => {
    const { openingCashDCents: D, openingEquityE0Cents: E0 } = DEFAULT_CONFIG;
    expect(bps(D, DEFAULT_CONFIG.maxBuyDebitBps)).toBe(500);
    expect(bps(E0, DEFAULT_CONFIG.lossHaltBps)).toBe(2_500);
    expect(bps(E0, DEFAULT_CONFIG.totalExposureCapBps)).toBe(10_000);
    expect(bps(E0, DEFAULT_CONFIG.perGameExposureCapBps)).toBe(1_000);
    expect(DEFAULT_CONFIG.buyLimitCapCents + DEFAULT_CONFIG.feeCentsPerContract).toBe(81);
  });
});

describe('boundary schemas accept the provided contract examples', () => {
  it('sample snapshot (UI contract) parses, except the one A17 audit-code deviation', () => {
    // The design sample logs a duplicate fill as code 'FILL_DUPLICATE', which types.ts defines only as an
    // AuditKind (not a ReasonCode/InfoCode). Assumption A17: kind FILL_DUPLICATE + code DUPLICATE_EVENT.
    const sample = blueprint('design/sample-snapshot.json') as { audit: { kind: string; code: string }[] };
    const issues = SnapshotSchema.safeParse(sample).error?.issues.map((i) => i.path.join('.'));
    expect(issues).toEqual(['audit.17.code']);
    expect(sample.audit[17]).toMatchObject({ kind: 'FILL_DUPLICATE', code: 'FILL_DUPLICATE' });

    const corrected = structuredClone(sample);
    const dup = corrected.audit[17];
    if (dup) dup.code = 'DUPLICATE_EVENT';
    expect(() => SnapshotSchema.parse(corrected)).not.toThrow();
  });

  it('representative scenario fixture parses', () => {
    const s = ScenarioSchema.parse(blueprint('fixtures-spec/scenarios/representative-day.json'));
    expect(s.name).toBe('representative-day');
    expect(s.seed.mode).toBe('LIVE');
    expect(s.events.length).toBeGreaterThan(0);
  });

  it('representative adapter script parses', () => {
    const script = AdapterScriptSchema.parse(blueprint('fixtures-spec/scripts/representative.json'));
    expect(script.rules).toHaveLength(3);
  });

  it('04-contracts example events and command parse', () => {
    const events = [
      {
        kind: 'TRADE',
        id: 'tr-1',
        ticker: 'KXGAME-A',
        gameId: 'G1',
        seq: 1,
        executedAtMs: T0 + 1000,
        receivedAtMs: T0 + 1000,
        priceCents: 79,
      },
      {
        kind: 'BOOK',
        id: 'bk-1',
        ticker: 'KXGAME-A',
        gameId: 'G1',
        seq: 1,
        executedAtMs: T0 + 4500,
        receivedAtMs: T0 + 4500,
        yesBids: [[79, 10]],
        noBids: [[20, 10]],
      },
      {
        kind: 'FILL',
        fillId: 'f-1',
        orderId: 'ord-000001',
        side: 'BUY',
        qty: 6,
        priceCents: 80,
        feeCents: 6,
        executedAtMs: T0 + 5100,
        receivedAtMs: T0 + 5150,
      },
      {
        kind: 'ORDER_OUTCOME',
        id: 'oo-1',
        orderId: 'ord-000001',
        status: 'TERMINAL',
        cumulativeFilledQty: 6,
        receivedAtMs: T0 + 5200,
      },
      { kind: 'OPERATOR', id: 'op-1', action: 'PAUSE', receivedAtMs: T0 + 100_000 },
    ];
    for (const e of events) expect(EngineEventSchema.parse(e)).toEqual(e);
    const cmd = {
      type: 'PLACE_ORDER',
      commandId: 'cmd-000001',
      intentId: 'int-000001',
      orderId: 'ord-000001',
      ledger: 'PRODUCTION',
      ticker: 'KXGAME-A',
      gameId: 'G1',
      side: 'BUY',
      tif: 'IOC',
      limitPriceCents: 80,
      qty: 6,
      issuedAtMs: T0 + 5000,
    };
    expect(CommandSchema.parse(cmd)).toEqual(cmd);
  });

  it('a minimal durable state parses', () => {
    expect(EngineStateSchema.parse(validState())).toEqual(validState());
  });
});

describe('boundary schemas reject unsafe input', () => {
  const trade = {
    kind: 'TRADE',
    id: 't',
    ticker: 'A',
    gameId: 'G1',
    seq: 1,
    executedAtMs: T0,
    receivedAtMs: T0,
    priceCents: 79,
  };

  it.each([
    ['float price (no floats for money)', { ...trade, priceCents: 79.5 }],
    ['price off the 1..99 grid', { ...trade, priceCents: 100 }],
    ['unknown field (strict fixtures)', { ...trade, pricecents: 79 }],
    ['unknown kind', { ...trade, kind: 'QUOTE' }],
  ])('rejects trade with %s', (_label, input) => {
    expect(EngineEventSchema.safeParse(input).success).toBe(false);
  });

  it('rejects TERMINAL outcome without cumulativeFilledQty', () => {
    const e = { kind: 'ORDER_OUTCOME', id: 'o', orderId: 'ord-1', status: 'TERMINAL', receivedAtMs: T0 };
    expect(EngineEventSchema.safeParse(e).success).toBe(false);
    expect(EngineEventSchema.safeParse({ ...e, status: 'UNKNOWN' }).success).toBe(true);
  });

  it('rejects zero-qty and fractional fills', () => {
    const f = {
      kind: 'FILL',
      fillId: 'f',
      orderId: 'o',
      side: 'BUY',
      qty: 0,
      priceCents: 80,
      feeCents: 0,
      executedAtMs: T0,
      receivedAtMs: T0,
    };
    expect(EngineEventSchema.safeParse(f).success).toBe(false);
    expect(EngineEventSchema.safeParse({ ...f, qty: 1.5, feeCents: 1 }).success).toBe(false);
  });

  it('rejects state with float cash or a wrong schemaVersion', () => {
    const s = validState();
    expect(EngineStateSchema.safeParse({ ...s, ledger: { ...s.ledger, cashCents: 500.5 } }).success).toBe(false);
    expect(EngineStateSchema.safeParse({ ...s, schemaVersion: 2 }).success).toBe(false);
  });
});
