import { z } from 'zod';
import { AuditEntrySchema, ReasonCodeSchema } from './audit.ts';
import { CommandSchema } from './commands.ts';
import {
  CentsSchema,
  GameIdSchema,
  IdSchema,
  ModeSchema,
  MsSchema,
  NonNegCentsSchema,
  QtySchema,
  SideSchema,
  TickerSchema,
} from './primitives.ts';
import { ExitStateSchema, IntentStatusSchema } from './state.ts';

/* UI snapshot (types.ts §7). The panel parses /snapshot.json with this schema (read-only). */

export const EntryBlockReasonSchema = z.strictObject({
  scope: z.enum(['GLOBAL', 'TICKER']),
  ticker: TickerSchema.exactOptional(),
  code: ReasonCodeSchema,
  message: z.string(),
});

/** perContractCents is display-only (may be fractional); engine logic never uses it. */
const MarkSchema = z.strictObject({
  proceedsCents: NonNegCentsSchema,
  qty: QtySchema,
  perContractCents: z.number(),
});

export const SnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  generatedAtMs: MsSchema,
  source: z.strictObject({ fixture: z.string(), engineVersion: z.string() }),
  mode: ModeSchema,
  riskHalt: z.strictObject({
    halted: z.boolean(),
    atMs: MsSchema.nullable(),
    lossCents: CentsSchema.nullable(),
    thresholdCents: CentsSchema,
  }),
  recovery: z.strictObject({ resumeRequired: z.boolean(), reason: z.string().nullable() }),
  entryBlockReasons: z.array(EntryBlockReasonSchema),
  cash: z.strictObject({
    cashCents: CentsSchema,
    reservedCents: NonNegCentsSchema,
    freeCents: CentsSchema,
    openingCashDCents: CentsSchema,
    perBuyLimitCents: CentsSchema,
    grossBuySpendTodayCents: NonNegCentsSchema,
    dailyGrossBuyCapCents: CentsSchema,
  }),
  quota: z.strictObject({
    filledBuysToday: z.number().int().nonnegative(),
    pendingEntrySlots: z.number().int().nonnegative(),
    max: z.literal(100),
  }),
  exposure: z.strictObject({
    totalCents: NonNegCentsSchema,
    totalCapCents: CentsSchema,
    byGame: z.array(z.strictObject({ gameId: GameIdSchema, cents: NonNegCentsSchema, capCents: CentsSchema })),
    activeSlots: z.number().int().nonnegative(),
    maxSlots: z.literal(20),
  }),
  loss: z.strictObject({
    E0: CentsSchema,
    F: CentsSchema,
    C: CentsSchema,
    L: CentsSchema.nullable(),
    dailyLossCents: CentsSchema.nullable(),
    haltThresholdCents: CentsSchema,
  }),
  positions: z.array(
    z.strictObject({
      ticker: TickerSchema,
      gameId: GameIdSchema,
      heldQty: QtySchema,
      entryQty: QtySchema,
      stopRef: MarkSchema,
      lastMark: MarkSchema.extend({ bookId: IdSchema, fresh: z.boolean() }).nullable(),
      exitState: ExitStateSchema,
      soldQty: QtySchema,
    }),
  ),
  openIntents: z.array(
    z.strictObject({
      intentId: IdSchema,
      orderId: IdSchema,
      side: SideSchema,
      ticker: TickerSchema,
      status: IntentStatusSchema,
      plannedQty: QtySchema,
      verifiedFilledQty: QtySchema,
      reservedRemainingCents: NonNegCentsSchema,
    }),
  ),
  commands: z.array(CommandSchema),
  audit: z.array(AuditEntrySchema),
});
