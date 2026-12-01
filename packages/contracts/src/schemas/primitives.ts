import { z } from 'zod';

/**
 * Primitive boundary schemas. Money is integer cents, quantities are whole contracts,
 * time is integer epoch ms. Floats are rejected at the I/O boundary.
 */

/** Signed integer cents (cash, flows, losses can be any integer). */
export const CentsSchema = z.number().int();
/** Non-negative integer cents (reservations, exposure, costs). */
export const NonNegCentsSchema = z.number().int().nonnegative();
/** Price on the 1¢ grid, 1..99 inclusive. */
export const PriceCentsSchema = z.number().int().min(1).max(99);
/** Whole contracts, ≥ 0. */
export const QtySchema = z.number().int().nonnegative();
/** Whole contracts, > 0 (fills). */
export const PositiveQtySchema = z.number().int().positive();
/** Integer epoch milliseconds. */
export const MsSchema = z.number().int().nonnegative();
/** Strictly increasing per-ticker stream sequence. */
export const SeqSchema = z.number().int().nonnegative();

export const IdSchema = z.string().min(1);
export const TickerSchema = z.string().min(1);
export const GameIdSchema = z.string().min(1);
/** 'YYYY-MM-DD' (UTC day). */
export const UtcDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PriceLevelSchema = z.tuple([PriceCentsSchema, QtySchema]).readonly();

export const SideSchema = z.enum(['BUY', 'SELL']);
export const LedgerSchema = z.enum(['PRODUCTION', 'DEMO']);
export const ModeSchema = z.enum(['LIVE', 'EXIT_ONLY', 'OFF', 'DEMO', 'STOPPING']);
