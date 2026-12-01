import type { Cents, EngineState, GameId, Ledger, OrderIntent, Position, Reservation, Ticker } from '@kairos/contracts';

/*
 * Ledger queries (06 §6.1–6.5). Pure and integer-only.
 * C = total cash (reservations never debit it), R = Σ remaining reservations, free = C − R.
 */

/** Remaining reserved allowance of one reservation. */
export const remainingCents = (r: Reservation): Cents => r.maxDebitCents - r.consumedCents;

/** R: Σ remaining over all reservations. */
export const reservedCents = (state: EngineState): Cents =>
  Object.values(state.ledger.reservations).reduce((sum, r) => sum + remainingCents(r), 0);

/** R-LED-06: reservations encumber cash (free = C − R) but never debit C twice. */
export const freeCashCents = (state: EngineState): Cents => state.ledger.cashCents - reservedCents(state);

/** R-ENT-06: buy orders admitted but without a verified positive fill (or a confirmed zero-fill). */
export const pendingEntrySlots = (state: EngineState): number =>
  Object.values(state.ledger.reservations).filter((r) => r.holdsEntrySlot).length;

export const isOpenIntent = (i: OrderIntent): boolean => i.status !== 'CLOSED';
export const isOpenPosition = (p: Position): boolean => p.ownedQty > 0 || p.exit.state !== 'CLOSED';

export const intentsOn = (state: EngineState, ticker: Ticker): OrderIntent[] =>
  Object.values(state.intents).filter((i) => i.ticker === ticker);

export const findIntentByOrderId = (state: EngineState, orderId: string): OrderIntent | undefined =>
  Object.values(state.intents).find((i) => i.orderId === orderId);

/** Contract slots in use: tickers with an open BUY intent or an open position (max 20). */
export function activeTickers(state: EngineState): Set<Ticker> {
  const tickers = new Set<Ticker>();
  for (const i of Object.values(state.intents)) if (i.side === 'BUY' && isOpenIntent(i)) tickers.add(i.ticker);
  for (const p of Object.values(state.positions)) if (isOpenPosition(p)) tickers.add(p.ticker);
  return tickers;
}

/**
 * R-LED-05 / A8: cost-based exposure of a held position, scaled to the quantity still owned and
 * rounded UP (conservative): ceil(cost × owned / entryQty) + ceil(fees × owned / entryQty).
 */
export function positionExposureCents(p: Position): Cents {
  if (p.entryQty <= 0 || p.ownedQty <= 0) return 0;
  const scale = (total: Cents): Cents => Math.ceil((total * p.ownedQty) / p.entryQty);
  return scale(p.entryCostCents) + scale(p.entryFeesCents);
}

/** R-LED-05 / R-ENT-07: exposure = positions' remaining cost+fees + max pending buy debits, per game. */
export function exposure(state: EngineState): { totalCents: Cents; byGame: Map<GameId, Cents> } {
  const byGame = new Map<GameId, Cents>();
  const add = (gameId: GameId, cents: Cents) => byGame.set(gameId, (byGame.get(gameId) ?? 0) + cents);
  for (const p of Object.values(state.positions)) add(p.gameId, positionExposureCents(p));
  for (const r of Object.values(state.ledger.reservations)) add(r.gameId, remainingCents(r));
  let totalCents = 0;
  for (const cents of byGame.values()) totalCents += cents;
  return { totalCents, byGame };
}

/** Writes go to the DEMO ledger only in DEMO mode (R-MOD-04). */
export const ledgerFor = (state: EngineState): Ledger => (state.mode === 'DEMO' ? 'DEMO' : 'PRODUCTION');

/** UTC day of an epoch-ms instant ('YYYY-MM-DD'). Deterministic: always called with an argument. */
export const utcDateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** External allocation/deposit/withdrawal: changes C and F together, never D (R-ENT-09, R-LED-07). */
export function applyExternalFlow(state: EngineState, amountCents: Cents): EngineState {
  return {
    ...state,
    ledger: {
      ...state.ledger,
      cashCents: state.ledger.cashCents + amountCents,
      externalNetFlowsCents: state.ledger.externalNetFlowsCents + amountCents,
    },
  };
}

export const withIntent = (state: EngineState, intent: OrderIntent): EngineState => ({
  ...state,
  intents: { ...state.intents, [intent.intentId]: intent },
});

export const withPosition = (state: EngineState, position: Position): EngineState => ({
  ...state,
  positions: { ...state.positions, [position.ticker]: position },
});

export function withReservation(state: EngineState, intentId: string, r: Reservation | null): EngineState {
  const reservations = { ...state.ledger.reservations };
  if (r === null) delete reservations[intentId];
  else reservations[intentId] = r;
  return { ...state, ledger: { ...state.ledger, reservations } };
}
