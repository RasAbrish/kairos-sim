import { z } from 'zod';
import {
  GameIdSchema,
  IdSchema,
  LedgerSchema,
  MsSchema,
  PositiveQtySchema,
  PriceCentsSchema,
  SideSchema,
  TickerSchema,
} from './primitives.ts';

/* Output commands (types.ts §2). RECONCILE_ORDER is a read-only query, not a write. */

export const PlaceOrderCommandSchema = z.strictObject({
  type: z.literal('PLACE_ORDER'),
  commandId: IdSchema,
  intentId: IdSchema,
  orderId: IdSchema,
  ledger: LedgerSchema,
  ticker: TickerSchema,
  gameId: GameIdSchema,
  side: SideSchema,
  tif: z.literal('IOC'),
  limitPriceCents: PriceCentsSchema,
  qty: PositiveQtySchema,
  issuedAtMs: MsSchema,
});

export const CancelOrderCommandSchema = z.strictObject({
  type: z.literal('CANCEL_ORDER'),
  commandId: IdSchema,
  orderId: IdSchema,
  ledger: LedgerSchema,
  reason: z.enum(['EXIT_ONLY_CANCEL_PENDING_BUY', 'STOPPING_CANCEL', 'OPERATOR']),
  issuedAtMs: MsSchema,
});

export const ReconcileOrderCommandSchema = z.strictObject({
  type: z.literal('RECONCILE_ORDER'),
  commandId: IdSchema,
  orderId: IdSchema,
  issuedAtMs: MsSchema,
});

export const CommandSchema = z.discriminatedUnion('type', [
  PlaceOrderCommandSchema,
  CancelOrderCommandSchema,
  ReconcileOrderCommandSchema,
]);
