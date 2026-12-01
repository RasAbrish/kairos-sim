import { z } from 'zod';
import {
  CentsSchema,
  GameIdSchema,
  IdSchema,
  MsSchema,
  PositiveQtySchema,
  PriceCentsSchema,
  PriceLevelSchema,
  QtySchema,
  SeqSchema,
  SideSchema,
  TickerSchema,
} from './primitives.ts';

/* Input events (types.ts §1). Strict objects: a typo'd field in a fixture is an error, not silently dropped. */

export const TradeEventSchema = z.strictObject({
  kind: z.literal('TRADE'),
  id: IdSchema,
  ticker: TickerSchema,
  gameId: GameIdSchema,
  seq: SeqSchema,
  executedAtMs: MsSchema,
  receivedAtMs: MsSchema,
  priceCents: PriceCentsSchema,
});

export const BookEventSchema = z.strictObject({
  kind: z.literal('BOOK'),
  id: IdSchema,
  ticker: TickerSchema,
  gameId: GameIdSchema,
  seq: SeqSchema,
  executedAtMs: MsSchema,
  receivedAtMs: MsSchema,
  yesBids: z.array(PriceLevelSchema),
  noBids: z.array(PriceLevelSchema),
});

export const FillEventSchema = z.strictObject({
  kind: z.literal('FILL'),
  fillId: IdSchema,
  orderId: IdSchema,
  side: SideSchema,
  qty: PositiveQtySchema,
  priceCents: PriceCentsSchema,
  feeCents: z.number().int().nonnegative(),
  executedAtMs: MsSchema,
  receivedAtMs: MsSchema,
});

export const OrderOutcomeEventSchema = z
  .strictObject({
    kind: z.literal('ORDER_OUTCOME'),
    id: IdSchema,
    orderId: IdSchema,
    status: z.enum(['TERMINAL', 'UNKNOWN']),
    cumulativeFilledQty: QtySchema.exactOptional(),
    reason: z.string().exactOptional(),
    receivedAtMs: MsSchema,
  })
  .refine((e) => e.status !== 'TERMINAL' || e.cumulativeFilledQty !== undefined, {
    message: 'cumulativeFilledQty is required when status is TERMINAL',
    path: ['cumulativeFilledQty'],
  });

export const OperatorActionEventSchema = z.strictObject({
  kind: z.literal('OPERATOR'),
  id: IdSchema,
  action: z.enum(['PAUSE', 'STOP', 'RESUME']),
  receivedAtMs: MsSchema,
});

export const ValuationEventSchema = z.strictObject({
  kind: z.literal('VALUATION'),
  id: IdSchema,
  netLiquidationCents: CentsSchema,
  asOfMs: MsSchema,
  receivedAtMs: MsSchema,
});

export const ExternalFlowEventSchema = z.strictObject({
  kind: z.literal('EXTERNAL_FLOW'),
  id: IdSchema,
  amountCents: CentsSchema,
  receivedAtMs: MsSchema,
});

export const TickEventSchema = z.strictObject({
  kind: z.literal('TICK'),
  id: IdSchema,
  receivedAtMs: MsSchema,
});

export const EngineEventSchema = z.discriminatedUnion('kind', [
  TradeEventSchema,
  BookEventSchema,
  FillEventSchema,
  OrderOutcomeEventSchema,
  OperatorActionEventSchema,
  ValuationEventSchema,
  ExternalFlowEventSchema,
  TickEventSchema,
]);
