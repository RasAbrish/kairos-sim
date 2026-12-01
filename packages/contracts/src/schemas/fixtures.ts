import { z } from 'zod';
import { EngineEventSchema } from './events.ts';
import {
  CentsSchema,
  IdSchema,
  ModeSchema,
  MsSchema,
  PositiveQtySchema,
  PriceCentsSchema,
  QtySchema,
  SideSchema,
  TickerSchema,
} from './primitives.ts';
import { DayBaselineSchema, OrderIntentSchema, PositionSchema, ReservationSchema } from './state.ts';

/* Fixture-side contracts (04-contracts §4.3–4.4) and the risk config. Not part of types.ts,
 * so their TypeScript types are inferred from these schemas. */

const AfterMsSchema = MsSchema;

export const ScriptStepSchema = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('FILL'),
    qty: PositiveQtySchema,
    priceCents: PriceCentsSchema,
    feeCents: z.number().int().nonnegative().exactOptional(),
    afterMs: AfterMsSchema,
    receivedDelayMs: MsSchema.exactOptional(),
    fillId: IdSchema.exactOptional(),
  }),
  z.strictObject({ do: z.literal('TERMINAL'), cumulativeFilledQty: QtySchema, afterMs: AfterMsSchema }),
  z.strictObject({ do: z.literal('UNKNOWN'), afterMs: AfterMsSchema }),
  z.strictObject({ do: z.literal('DUPLICATE_LAST_FILL'), afterMs: AfterMsSchema }),
]);

export const ScriptRuleSchema = z.strictObject({
  match: z.strictObject({
    side: SideSchema.exactOptional(),
    ticker: TickerSchema.exactOptional(),
    /** n-th matching order, 1-based */
    nth: z.number().int().positive().exactOptional(),
  }),
  ack: z.strictObject({ accepted: z.boolean() }).exactOptional(),
  // biome-ignore lint/suspicious/noThenProperty: field name is fixed by the adapter-script contract (04-contracts §4.3)
  then: z.array(ScriptStepSchema),
});

export const AdapterScriptSchema = z.strictObject({
  rules: z.array(ScriptRuleSchema),
  defaultBehavior: z.enum(['NONE', 'FULL_FILL_AT_LIMIT']),
});

/** Seed of a scenario: the documented subset of EngineState a fixture author sets. */
export const ScenarioSeedSchema = z.strictObject({
  mode: ModeSchema,
  day: DayBaselineSchema,
  ledger: z.strictObject({
    cashCents: CentsSchema,
    externalNetFlowsCents: CentsSchema,
  }),
  positions: z.array(PositionSchema).default([]),
  intents: z.array(OrderIntentSchema).default([]),
  reservations: z.array(ReservationSchema).default([]),
});

export const ScenarioSchema = z.strictObject({
  $schema: z.string().exactOptional(),
  name: z.string().min(1),
  description: z.string().exactOptional(),
  seed: ScenarioSeedSchema,
  /** path relative to the scenario file */
  adapterScript: z.string().min(1),
  /** test-only metadata; the replay runner ignores it */
  expected: z.record(z.string(), z.unknown()).exactOptional(),
  events: z.array(EngineEventSchema),
});

const BpsSchema = z.number().int().nonnegative().max(10_000);

export const RiskConfigSchema = z.strictObject({
  openingCashDCents: CentsSchema,
  openingEquityE0Cents: CentsSchema,
  maxBuyDebitBps: BpsSchema,
  lossHaltBps: BpsSchema,
  totalExposureCapBps: BpsSchema,
  perGameExposureCapBps: BpsSchema,
  maxContractSlots: z.number().int().positive(),
  maxFilledBuyOrdersPerDay: z.number().int().positive(),
  armWindowMs: MsSchema,
  cooldownMs: MsSchema,
  maxTradeAgeMs: MsSchema,
  maxBookAgeMs: MsSchema,
  entryLowMaxCents: PriceCentsSchema,
  entryCrossCents: PriceCentsSchema,
  buyLimitCapCents: PriceCentsSchema,
  sellFloorOffsetCents: z.number().int().nonnegative(),
  sellDepthOffsetCents: z.number().int().nonnegative(),
  exitRetryMinMs: MsSchema,
  feeCentsPerContract: z.number().int().nonnegative(),
  dailyGrossBuyCapCents: z.union([z.number().int().nonnegative(), z.literal('DERIVED')]),
});

export type ScriptStep = z.output<typeof ScriptStepSchema>;
export type ScriptRule = z.output<typeof ScriptRuleSchema>;
export type AdapterScript = z.output<typeof AdapterScriptSchema>;
export type ScenarioSeed = z.output<typeof ScenarioSeedSchema>;
export type Scenario = z.output<typeof ScenarioSchema>;
