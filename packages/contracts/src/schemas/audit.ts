import { z } from 'zod';
import { CommandSchema } from './commands.ts';
import { IdSchema, MsSchema, TickerSchema } from './primitives.ts';

/* Audit trace + reason codes (types.ts §5–6). The const arrays are checked against the
 * ReasonCode / InfoCode / AuditKind unions in type-assertions.ts, so they cannot drift. */

export const AUDIT_KINDS = [
  'EVENT_ACCEPTED',
  'EVENT_REJECTED',
  'SIGNAL',
  'SKIP',
  'BLOCK',
  'COMMAND',
  'ACK',
  'FILL_APPLIED',
  'FILL_DUPLICATE',
  'RESERVATION',
  'RELEASE',
  'MODE',
  'HALT',
  'RECOVERY',
  'EXIT',
  'PERSIST',
] as const;

export const REASON_CODES = [
  // event hygiene
  'DUPLICATE_EVENT',
  'OUT_OF_ORDER',
  'STALE_EVENT',
  'FUTURE_TIMESTAMP',
  'INVALID_EVENT',
  // signal
  'STARTUP_HIGH',
  'NOT_ARMED',
  'ARM_EXPIRED',
  'SIGNAL_CONSUMED',
  'COOLDOWN_ACTIVE',
  'NEEDS_NEW_LOW',
  // entry guards
  'MODE_BLOCKS_BUY',
  'RISK_HALTED',
  'RECOVERY_RESUME_REQUIRED',
  'MISSING_DAY_BASELINE',
  'ACTIVE_INTENT_OR_POSITION',
  'UNKNOWN_ORDER_ON_CONTRACT',
  'BOOK_MISSING',
  'BOOK_STALE',
  'ASK_ABOVE_CAP',
  'NO_ASK_DEPTH',
  'SIZE_ZERO_PER_BUY',
  'SIZE_ZERO_FREE_CASH',
  'SIZE_ZERO_DAILY_SPEND',
  'SIZE_ZERO_TOTAL_EXPOSURE',
  'SIZE_ZERO_GAME_EXPOSURE',
  'INSUFFICIENT_SELL_DEPTH',
  'SLOT_CAP',
  'DAILY_BUY_QUOTA',
  // exit guards
  'EXIT_NO_BIDS',
  'EXIT_BOOK_STALE',
  'EXIT_SELL_UNKNOWN',
  'EXIT_RETRY_WAIT',
  'EXIT_SELL_PENDING',
  'MODE_BLOCKS_SELL',
  'NOTHING_OWNED',
] as const;

export const INFO_CODES = [
  'ARMED',
  'ARM_RENEWED',
  'CROSSING',
  'ADMITTED',
  'DISPATCHED',
  'ACKED',
  'BUY_FILL',
  'SELL_FILL',
  'SLOT_CONVERTED',
  'SLOT_RELEASED',
  'RESERVATION_RELEASED',
  'COOLDOWN_STARTED',
  'STOP_TRIGGERED',
  'STOP_NOT_TRIGGERED',
  'EXIT_LATCH_HELD',
  'POSITION_CLOSED',
  'RECONCILE_REQUESTED',
  'LOSS_EVALUATED',
  'MODE_CHANGED',
  'MODE_UNCHANGED',
  'HALT_TRIGGERED',
  'RESUME_ACCEPTED',
  'RESUME_REJECTED',
  'RESTORED_FROM_DISK',
  'MARKED_UNKNOWN_ON_RESTORE',
  'SAVED',
  'DAY_ROLLOVER',
] as const;

export const AuditKindSchema = z.enum(AUDIT_KINDS);
export const ReasonCodeSchema = z.enum(REASON_CODES);
export const InfoCodeSchema = z.enum(INFO_CODES);

export const AuditEntrySchema = z.strictObject({
  seq: z.number().int().positive(),
  atMs: MsSchema,
  kind: AuditKindSchema,
  code: z.union([ReasonCodeSchema, InfoCodeSchema]),
  ticker: TickerSchema.exactOptional(),
  eventId: IdSchema.exactOptional(),
  intentId: IdSchema.exactOptional(),
  detail: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const HandleResultSchema = z.strictObject({
  commands: z.array(CommandSchema),
  audit: z.array(AuditEntrySchema),
});
