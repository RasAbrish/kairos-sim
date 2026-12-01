import { z } from 'zod';
import {
  CentsSchema,
  GameIdSchema,
  IdSchema,
  LedgerSchema,
  ModeSchema,
  MsSchema,
  NonNegCentsSchema,
  PriceCentsSchema,
  PriceLevelSchema,
  QtySchema,
  SeqSchema,
  SideSchema,
  TickerSchema,
  UtcDateSchema,
} from './primitives.ts';

/* Durable state (types.ts §4). Validated when state.json is loaded (R-REC-01). */

export const DayBaselineSchema = z.strictObject({
  utcDate: UtcDateSchema,
  status: z.enum(['VERIFIED', 'MISSING']),
  openingCashD: CentsSchema,
  openingEquityE0: CentsSchema,
  filledBuysToday: z.number().int().nonnegative(),
  grossBuySpendCents: NonNegCentsSchema,
});

export const ReservationSchema = z.strictObject({
  intentId: IdSchema,
  ticker: TickerSchema,
  gameId: GameIdSchema,
  maxDebitCents: NonNegCentsSchema,
  consumedCents: NonNegCentsSchema,
  holdsEntrySlot: z.boolean(),
  createdAtMs: MsSchema,
});

export const IntentStatusSchema = z.enum([
  'PENDING_SUBMIT',
  'SUBMITTED',
  'UNKNOWN',
  'TERMINAL_AWAITING_FILLS',
  'CLOSED',
]);

export const OrderIntentSchema = z.strictObject({
  intentId: IdSchema,
  orderId: IdSchema,
  side: SideSchema,
  ledger: LedgerSchema,
  ticker: TickerSchema,
  gameId: GameIdSchema,
  plannedQty: QtySchema,
  limitPriceCents: PriceCentsSchema,
  status: IntentStatusSchema,
  verifiedFilledQty: QtySchema,
  reportedCumulativeFilledQty: QtySchema.nullable(),
  fillIds: z.array(IdSchema),
  firstFillUtcDate: UtcDateSchema.nullable(),
  entryBookId: IdSchema.nullable(),
  createdAtMs: MsSchema,
  terminalAtMs: MsSchema.nullable(),
});

export const StopRefSchema = z.strictObject({
  proceedsCents: NonNegCentsSchema,
  qty: QtySchema,
});

export const ExitStateSchema = z.enum([
  'WATCHING',
  'LATCHED',
  'SELL_PENDING',
  'SELL_UNKNOWN',
  'RETRY_WAIT',
  'BLOCKED_NO_BIDS',
  'BLOCKED_STALE_BOOK',
  'CLOSED',
]);

export const PositionSchema = z.strictObject({
  ticker: TickerSchema,
  gameId: GameIdSchema,
  ownedQty: QtySchema,
  entryQty: QtySchema,
  entryCostCents: NonNegCentsSchema,
  entryFeesCents: NonNegCentsSchema,
  stopRef: StopRefSchema,
  entryBookId: IdSchema,
  exit: z.strictObject({
    state: ExitStateSchema,
    latchedAtMs: MsSchema.nullable(),
    activeSellIntentId: IdSchema.nullable(),
    lastSellTerminalAtMs: MsSchema.nullable(),
    soldQty: QtySchema,
  }),
  openedAtMs: MsSchema,
});

export const SignalStateSchema = z.strictObject({
  ticker: TickerSchema,
  phase: z.enum(['IDLE', 'ARMED', 'CONSUMED', 'COOLDOWN']),
  lastTradePriceCents: PriceCentsSchema.nullable(),
  lastTradeExecutedAtMs: MsSchema.nullable(),
  armedAtMs: MsSchema.nullable(),
  armExpiresAtMs: MsSchema.nullable(),
  cooldownUntilMs: MsSchema.nullable(),
  needsNewLow: z.boolean(),
});

export const PersistedBookSchema = z.strictObject({
  id: IdSchema,
  ticker: TickerSchema,
  executedAtMs: MsSchema,
  yesBids: z.array(PriceLevelSchema),
  noBids: z.array(PriceLevelSchema),
});

export const EngineStateSchema = z.strictObject({
  schemaVersion: z.literal(1),
  mode: ModeSchema,
  riskHalt: z.strictObject({
    halted: z.boolean(),
    atMs: MsSchema.nullable(),
    lossCents: CentsSchema.nullable(),
  }),
  recovery: z.strictObject({
    resumeRequired: z.boolean(),
    reason: z.string().nullable(),
  }),
  day: DayBaselineSchema,
  ledger: z.strictObject({
    cashCents: CentsSchema,
    externalNetFlowsCents: CentsSchema,
    valuation: z.strictObject({ netLiquidationCents: CentsSchema, asOfMs: MsSchema }).nullable(),
    reservations: z.record(IdSchema, ReservationSchema),
  }),
  intents: z.record(IdSchema, OrderIntentSchema),
  positions: z.record(TickerSchema, PositionSchema),
  signals: z.record(TickerSchema, SignalStateSchema),
  books: z.record(IdSchema, PersistedBookSchema),
  latestBookIdByTicker: z.record(TickerSchema, IdSchema),
  streams: z.strictObject({
    lastTradeSeq: z.record(TickerSchema, SeqSchema),
    lastBookSeq: z.record(TickerSchema, SeqSchema),
    seenEventIds: z.array(IdSchema),
    appliedFillIds: z.array(IdSchema),
  }),
  counters: z.strictObject({
    intent: z.number().int().nonnegative(),
    command: z.number().int().nonnegative(),
    audit: z.number().int().nonnegative(),
  }),
});
