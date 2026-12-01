import type { EngineEvent, EngineState, Ms, PriceLevel, ReasonCode, RiskConfig } from '@kairos/contracts';

/** A16: bounded memory of accepted event ids; seq checks reject older replays anyway. */
export const SEEN_EVENT_IDS_CAP = 10_000;

export type HygieneRejectCode = Extract<
  ReasonCode,
  'DUPLICATE_EVENT' | 'OUT_OF_ORDER' | 'STALE_EVENT' | 'FUTURE_TIMESTAMP' | 'INVALID_EVENT'
>;

export type HygieneResult =
  | { ok: true }
  | {
      ok: false;
      /** A17: replayed fills are audited kind FILL_DUPLICATE with code DUPLICATE_EVENT. */
      auditKind: 'EVENT_REJECTED' | 'FILL_DUPLICATE';
      code: HygieneRejectCode;
      detail: Record<string, string | number | null>;
    };

type StreamsView = Pick<EngineState, 'streams'>;

const reject = (code: HygieneRejectCode, detail: Record<string, string | number | null> = {}): HygieneResult => ({
  ok: false,
  auditKind: 'EVENT_REJECTED',
  code,
  detail,
});

const isInt = (n: number): boolean => Number.isInteger(n);
const isPrice = (n: number): boolean => isInt(n) && n >= 1 && n <= 99;
const isQty = (n: number): boolean => isInt(n) && n >= 0;
const levelsOk = (levels: ReadonlyArray<PriceLevel>): boolean => levels.every(([p, q]) => isPrice(p) && isQty(q));

/** Defence in depth: zod validates fixtures at the boundary, but the core never trusts floats for money. */
function isStructurallyValid(event: EngineEvent): boolean {
  switch (event.kind) {
    case 'TRADE':
      return isPrice(event.priceCents) && isQty(event.seq);
    case 'BOOK':
      return isQty(event.seq) && levelsOk(event.yesBids) && levelsOk(event.noBids);
    case 'FILL':
      return event.qty > 0 && isQty(event.qty) && isPrice(event.priceCents) && isQty(event.feeCents);
    case 'ORDER_OUTCOME':
      // TERMINAL must say how much filled, so in-transit fills are not released (R-LED-03).
      return (
        event.status === 'UNKNOWN' || (event.cumulativeFilledQty !== undefined && isQty(event.cumulativeFilledQty))
      );
    case 'VALUATION':
      return isInt(event.netLiquidationCents);
    case 'EXTERNAL_FLOW':
      return isInt(event.amountCents);
    case 'OPERATOR':
    case 'TICK':
      return true;
  }
}

/** The timestamp an event claims for itself, used for the future check. */
function claimedAtMs(event: EngineEvent): Ms | null {
  switch (event.kind) {
    case 'TRADE':
    case 'BOOK':
    case 'FILL':
      return event.executedAtMs;
    case 'VALUATION':
      return event.asOfMs;
    default:
      return null;
  }
}

/**
 * Event hygiene. Pure: decides only, never mutates. A rejected event causes NO state change
 * (its id and seq are not recorded). Check order: duplicate → invalid → future → out-of-order → stale.
 */
export function checkHygiene(state: StreamsView, event: EngineEvent, config: RiskConfig, now: Ms): HygieneResult {
  const { streams } = state;

  if (event.kind === 'FILL') {
    // R-EVT-05: fills dedupe by fillId; a replayed fill changes nothing.
    if (streams.appliedFillIds.includes(event.fillId)) {
      return { ok: false, auditKind: 'FILL_DUPLICATE', code: 'DUPLICATE_EVENT', detail: { fillId: event.fillId } };
    }
  } else if (streams.seenEventIds.includes(event.id)) {
    // R-EVT-01: duplicate event ids are rejected globally.
    return reject('DUPLICATE_EVENT', { eventId: event.id });
  }

  // A14 / safety: malformed numbers never reach the ledger.
  if (!isStructurallyValid(event)) return reject('INVALID_EVENT');

  // R-EVT-03: an event claiming to come from the future is rejected.
  const claimed = claimedAtMs(event);
  if (claimed !== null && claimed > now) return reject('FUTURE_TIMESTAMP', { claimedAtMs: claimed, now });

  if (event.kind === 'TRADE' || event.kind === 'BOOK') {
    // R-EVT-02: per-ticker, per-stream seq must strictly increase.
    const seqs = event.kind === 'TRADE' ? streams.lastTradeSeq : streams.lastBookSeq;
    const last = seqs[event.ticker];
    if (last !== undefined && event.seq <= last) return reject('OUT_OF_ORDER', { seq: event.seq, lastSeq: last });

    // R-EVT-04: market data older than the max age is stale (stale trades never arm/cross,
    // stale books never trigger stops and are never a zero mark).
    const maxAge = event.kind === 'TRADE' ? config.maxTradeAgeMs : config.maxBookAgeMs;
    const age = now - event.executedAtMs;
    if (age > maxAge) return reject('STALE_EVENT', { ageMs: age, maxAgeMs: maxAge });
  }

  return { ok: true };
}

/**
 * Record an ACCEPTED event in the stream bookkeeping (ids + seq). Fills are recorded by the ledger
 * when actually applied (appliedFillIds), not here. Returns new state; input is not mutated.
 */
export function recordAccepted(state: EngineState, event: EngineEvent): EngineState {
  if (event.kind === 'FILL') return state;
  const { streams } = state;
  const seenEventIds = [...streams.seenEventIds, event.id].slice(-SEEN_EVENT_IDS_CAP);
  return {
    ...state,
    streams: {
      ...streams,
      seenEventIds,
      lastTradeSeq:
        event.kind === 'TRADE' ? { ...streams.lastTradeSeq, [event.ticker]: event.seq } : streams.lastTradeSeq,
      lastBookSeq: event.kind === 'BOOK' ? { ...streams.lastBookSeq, [event.ticker]: event.seq } : streams.lastBookSeq,
    },
  };
}
