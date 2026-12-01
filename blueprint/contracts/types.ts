/**
 * KAIROS SIM — AUTHORITATIVE CONTRACTS (v1)
 * -----------------------------------------------------------------------------
 * Copy into packages/contracts/src/ and derive zod schemas from these types
 * (fixtures + snapshot are validated at the I/O boundary; the engine core trusts
 * typed input).
 *
 * Rules that apply to EVERY field below:
 *  - Money is integer cents (`Cents`). Never floats. Never dollars.
 *  - Quantities are whole contracts (`Qty`, integer ≥ 0).
 *  - Time is integer epoch milliseconds (`Ms`) from the INJECTED clock. Day = UTC.
 *  - Price grid = 1¢, min price 1¢, max 99¢.
 *  - IDs are stable strings. The engine NEVER generates random IDs: it derives
 *    them from monotonic counters in persisted state (deterministic replay).
 */

export type Cents = number;
export type Qty = number;
export type Ms = number;
export type Ticker = string;
export type GameId = string;
export type PriceLevel = readonly [priceCents: Cents, qty: Qty];

/* ============================================================================
 * 1. INPUT EVENTS  (fixtures → replay runner → engine.handle(event))
 *    The replay runner advances the injected clock to `receivedAtMs` (or `atMs`)
 *    BEFORE calling engine.handle(). So `now === event.receivedAtMs`.
 * ==========================================================================*/

export interface TradeEvent {
  kind: 'TRADE';
  id: string;               // dedupe key (global)
  ticker: Ticker;
  gameId: GameId;
  seq: number;              // per-ticker TRADE stream sequence, strictly increasing
  executedAtMs: Ms;
  receivedAtMs: Ms;
  priceCents: Cents;        // YES trade price
}

export interface BookEvent {
  kind: 'BOOK';
  id: string;
  ticker: Ticker;
  gameId: GameId;
  seq: number;              // per-ticker BOOK stream sequence, strictly increasing
  executedAtMs: Ms;         // book snapshot time
  receivedAtMs: Ms;
  yesBids: PriceLevel[];    // sell YES into these
  noBids: PriceLevel[];     // YES ask = 100 − noBid price; buy YES against these
}

export type Side = 'BUY' | 'SELL';

export interface FillEvent {
  kind: 'FILL';
  fillId: string;           // dedupe key — a replayed fillId is a no-op
  orderId: string;
  side: Side;
  qty: Qty;                 // > 0
  priceCents: Cents;
  feeCents: Cents;          // mock: = qty (1¢/contract, each side)
  executedAtMs: Ms;         // decides the UTC day the fill is attributed to
  receivedAtMs: Ms;
}

export interface OrderOutcomeEvent {
  kind: 'ORDER_OUTCOME';
  id: string;
  orderId: string;
  /**
   * TERMINAL = order is done; nothing further will fill beyond
   *            `cumulativeFilledQty`. Fills may still ARRIVE later.
   * UNKNOWN  = venue status cannot be determined. Keep everything reserved.
   * NOTE: an ACK / orderId alone is never a fill (adapter submit() returns ack).
   */
  status: 'TERMINAL' | 'UNKNOWN';
  cumulativeFilledQty?: Qty; // required when TERMINAL
  reason?: string;
  receivedAtMs: Ms;
}

export interface OperatorActionEvent {
  kind: 'OPERATOR';
  id: string;
  action: 'PAUSE' | 'STOP' | 'RESUME';
  receivedAtMs: Ms;
}

/** Fixture-supplied conservative net liquidation value L of held positions. */
export interface ValuationEvent {
  kind: 'VALUATION';
  id: string;
  netLiquidationCents: Cents; // L
  asOfMs: Ms;
  receivedAtMs: Ms;
}

/** External allocation / deposit / withdrawal. Changes C and F together. Never D. */
export interface ExternalFlowEvent {
  kind: 'EXTERNAL_FLOW';
  id: string;
  amountCents: Cents;         // +deposit / −withdrawal
  receivedAtMs: Ms;
}

/** Pure clock advance (lets arm windows / cooldowns / retry timers elapse). */
export interface TickEvent {
  kind: 'TICK';
  id: string;
  receivedAtMs: Ms;
}

export type EngineEvent =
  | TradeEvent
  | BookEvent
  | FillEvent
  | OrderOutcomeEvent
  | OperatorActionEvent
  | ValuationEvent
  | ExternalFlowEvent
  | TickEvent;

/* ============================================================================
 * 2. OUTPUT COMMANDS  (engine → adapter). "Write commands" = PLACE_ORDER, CANCEL_ORDER.
 *    RECONCILE_ORDER is a read-only status query and is NOT a write.
 * ==========================================================================*/

export type Ledger = 'PRODUCTION' | 'DEMO';

export interface PlaceOrderCommand {
  type: 'PLACE_ORDER';
  commandId: string;        // `cmd-000017`
  intentId: string;         // `int-000005`
  orderId: string;          // client order id, stable: `ord-000005` (never re-sent)
  ledger: Ledger;
  ticker: Ticker;
  gameId: GameId;
  side: Side;
  tif: 'IOC';
  limitPriceCents: Cents;   // BUY: 80 cap. SELL: max(1, bestYesBid − 2)
  qty: Qty;
  issuedAtMs: Ms;
}

export interface CancelOrderCommand {
  type: 'CANCEL_ORDER';
  commandId: string;
  orderId: string;
  ledger: Ledger;
  reason: 'EXIT_ONLY_CANCEL_PENDING_BUY' | 'STOPPING_CANCEL' | 'OPERATOR';
  issuedAtMs: Ms;
}

export interface ReconcileOrderCommand {
  type: 'RECONCILE_ORDER';
  commandId: string;
  orderId: string;
  issuedAtMs: Ms;
}

export type Command = PlaceOrderCommand | CancelOrderCommand | ReconcileOrderCommand;
export type WriteCommand = PlaceOrderCommand | CancelOrderCommand;

/* ============================================================================
 * 3. ADAPTER PORT  (engine depends on this interface only)
 * ==========================================================================*/

export interface SubmitAck {
  orderId: string;
  accepted: boolean;          // ack only — NOT a fill
}

export interface ExchangeAdapter {
  submit(cmd: PlaceOrderCommand): Promise<SubmitAck>;
  cancel(cmd: CancelOrderCommand): Promise<void>;
  reconcile(cmd: ReconcileOrderCommand): Promise<void>;
  /** Every write the adapter received, in order. Tests assert on this. */
  readonly writeLog: ReadonlyArray<WriteCommand>;
}

export interface Clock {
  now(): Ms;
}

export interface StateStore {
  save(state: EngineState): Promise<void>;   // atomic: write tmp + rename
  load(): Promise<EngineState | null>;       // validates schemaVersion + zod
}

/* ============================================================================
 * 4. DURABLE STATE  (everything in here is persisted by save/load)
 * ==========================================================================*/

export type Mode = 'LIVE' | 'EXIT_ONLY' | 'OFF' | 'DEMO' | 'STOPPING';

export interface DayBaseline {
  utcDate: string;              // 'YYYY-MM-DD'
  status: 'VERIFIED' | 'MISSING';
  openingCashD: Cents;          // frozen for the day
  openingEquityE0: Cents;       // frozen for the day
  filledBuysToday: number;      // distinct buy orders with ≥1 positive fill this day
  grossBuySpendCents: Cents;    // fee-inclusive buy debits executed this day (never refunded by sales)
}

export interface Reservation {
  intentId: string;
  ticker: Ticker;
  gameId: GameId;
  maxDebitCents: Cents;         // q * (80 + fee) at admission
  consumedCents: Cents;         // verified fills (cost + fee) so far
  /** remaining = maxDebitCents − consumedCents; released only on confirmed non-use */
  holdsEntrySlot: boolean;      // true until first positive fill OR confirmed zero-fill terminal
  createdAtMs: Ms;
}

export type IntentStatus =
  | 'PENDING_SUBMIT'            // persisted, not yet acked (crash here ⇒ UNKNOWN on load)
  | 'SUBMITTED'                 // acked, awaiting fills/outcome
  | 'UNKNOWN'                   // venue status unknown — blocks re-entry / duplicate sells
  | 'TERMINAL_AWAITING_FILLS'   // terminal, but reported cumulativeFilledQty > verified fills
  | 'CLOSED';                   // fully reconciled

export interface OrderIntent {
  intentId: string;
  orderId: string;
  side: Side;
  ledger: Ledger;
  ticker: Ticker;
  gameId: GameId;
  plannedQty: Qty;
  limitPriceCents: Cents;
  status: IntentStatus;
  verifiedFilledQty: Qty;
  reportedCumulativeFilledQty: Qty | null;
  fillIds: string[];
  firstFillUtcDate: string | null;  // day the order was counted (BUY)
  entryBookId: string | null;       // BUY: persisted pre-submission book
  createdAtMs: Ms;
  terminalAtMs: Ms | null;
}

/** Stop reference as an exact rational: proceedsCents / qty. No floats. */
export interface StopRef {
  proceedsCents: Cents;  // gross proceeds of selling `qty` into the ENTRY book's YES bids
  qty: Qty;              // actual filled entry quantity
}

export type ExitState =
  | 'WATCHING'            // stop armed, not triggered
  | 'LATCHED'             // triggered; stays latched forever (rebounds, partials, restarts)
  | 'SELL_PENDING'        // IOC sell in flight
  | 'SELL_UNKNOWN'        // sell outcome unknown — NO further sells until reconciled
  | 'RETRY_WAIT'          // partial exit reconciled; wait ≥ 2000ms + fresh book
  | 'BLOCKED_NO_BIDS'
  | 'BLOCKED_STALE_BOOK'
  | 'CLOSED';

export interface Position {
  ticker: Ticker;
  gameId: GameId;
  ownedQty: Qty;                 // verified bot-owned only
  entryQty: Qty;                 // total filled on entry (no top-ups ever)
  entryCostCents: Cents;         // Σ qty*price of entry fills
  entryFeesCents: Cents;         // Σ entry fees
  stopRef: StopRef;
  entryBookId: string;
  exit: {
    state: ExitState;
    latchedAtMs: Ms | null;
    activeSellIntentId: string | null;
    lastSellTerminalAtMs: Ms | null;
    soldQty: Qty;
  };
  openedAtMs: Ms;
}

export type SignalPhase = 'IDLE' | 'ARMED' | 'CONSUMED' | 'COOLDOWN';

export interface SignalState {
  ticker: Ticker;
  phase: SignalPhase;
  lastTradePriceCents: Cents | null;     // last ACCEPTED trade
  lastTradeExecutedAtMs: Ms | null;
  armedAtMs: Ms | null;                  // execution time of qualifying low
  armExpiresAtMs: Ms | null;             // armedAtMs + 60000 (inclusive)
  cooldownUntilMs: Ms | null;
  needsNewLow: boolean;                  // after cooldown, a NEW ≤79 low (executedAt ≥ cooldownUntil) is required
}

export interface PersistedBook {
  id: string;
  ticker: Ticker;
  executedAtMs: Ms;
  yesBids: PriceLevel[];
  noBids: PriceLevel[];
}

export interface EngineState {
  schemaVersion: 1;
  mode: Mode;
  riskHalt: { halted: boolean; atMs: Ms | null; lossCents: Cents | null };
  recovery: { resumeRequired: boolean; reason: string | null };
  day: DayBaseline;
  ledger: {
    cashCents: Cents;                    // C — total cash (reservations do NOT debit it)
    externalNetFlowsCents: Cents;        // F
    valuation: { netLiquidationCents: Cents; asOfMs: Ms } | null; // L
    reservations: Record<string, Reservation>;
  };
  intents: Record<string, OrderIntent>;
  positions: Record<Ticker, Position>;
  signals: Record<Ticker, SignalState>;
  books: Record<string, PersistedBook>;  // latest per ticker + every entry reference book
  latestBookIdByTicker: Record<Ticker, string>;
  streams: {
    lastTradeSeq: Record<Ticker, number>;
    lastBookSeq: Record<Ticker, number>;
    seenEventIds: string[];              // bounded ring (e.g. last 10k); fills use appliedFillIds
    appliedFillIds: string[];
  };
  counters: { intent: number; command: number; audit: number };
}

/* ============================================================================
 * 5. HANDLE RESULT + AUDIT TRACE
 * ==========================================================================*/

export type AuditKind =
  | 'EVENT_ACCEPTED' | 'EVENT_REJECTED'
  | 'SIGNAL' | 'SKIP' | 'BLOCK'
  | 'COMMAND' | 'ACK'
  | 'FILL_APPLIED' | 'FILL_DUPLICATE'
  | 'RESERVATION' | 'RELEASE'
  | 'MODE' | 'HALT' | 'RECOVERY'
  | 'EXIT' | 'PERSIST';

export interface AuditEntry {
  seq: number;
  atMs: Ms;
  kind: AuditKind;
  code: ReasonCode | InfoCode;
  ticker?: Ticker;
  eventId?: string;
  intentId?: string;
  detail: Record<string, string | number | boolean | null>;
}

export interface HandleResult {
  commands: Command[];
  audit: AuditEntry[];
}

/* ============================================================================
 * 6. REASON CODES  (every skip/block MUST carry exactly one)
 * ==========================================================================*/

export type ReasonCode =
  // event hygiene
  | 'DUPLICATE_EVENT' | 'OUT_OF_ORDER' | 'STALE_EVENT' | 'FUTURE_TIMESTAMP' | 'INVALID_EVENT'
  // signal
  | 'STARTUP_HIGH' | 'NOT_ARMED' | 'ARM_EXPIRED' | 'SIGNAL_CONSUMED' | 'COOLDOWN_ACTIVE' | 'NEEDS_NEW_LOW'
  // entry guards
  | 'MODE_BLOCKS_BUY' | 'RISK_HALTED' | 'RECOVERY_RESUME_REQUIRED' | 'MISSING_DAY_BASELINE'
  | 'ACTIVE_INTENT_OR_POSITION' | 'UNKNOWN_ORDER_ON_CONTRACT'
  | 'BOOK_MISSING' | 'BOOK_STALE' | 'ASK_ABOVE_CAP' | 'NO_ASK_DEPTH'
  | 'SIZE_ZERO_PER_BUY' | 'SIZE_ZERO_FREE_CASH' | 'SIZE_ZERO_DAILY_SPEND'
  | 'SIZE_ZERO_TOTAL_EXPOSURE' | 'SIZE_ZERO_GAME_EXPOSURE'
  | 'INSUFFICIENT_SELL_DEPTH' | 'SLOT_CAP' | 'DAILY_BUY_QUOTA'
  // exit guards
  | 'EXIT_NO_BIDS' | 'EXIT_BOOK_STALE' | 'EXIT_SELL_UNKNOWN' | 'EXIT_RETRY_WAIT'
  | 'EXIT_SELL_PENDING' | 'MODE_BLOCKS_SELL' | 'NOTHING_OWNED';

export type InfoCode =
  | 'ARMED' | 'ARM_RENEWED' | 'CROSSING' | 'ADMITTED' | 'DISPATCHED' | 'ACKED'
  | 'BUY_FILL' | 'SELL_FILL' | 'SLOT_CONVERTED' | 'SLOT_RELEASED' | 'RESERVATION_RELEASED'
  | 'COOLDOWN_STARTED' | 'STOP_TRIGGERED' | 'STOP_NOT_TRIGGERED' | 'EXIT_LATCH_HELD' | 'POSITION_CLOSED'
  | 'RECONCILE_REQUESTED' | 'LOSS_EVALUATED'
  | 'MODE_CHANGED' | 'MODE_UNCHANGED' | 'HALT_TRIGGERED' | 'RESUME_ACCEPTED' | 'RESUME_REJECTED'
  | 'RESTORED_FROM_DISK' | 'MARKED_UNKNOWN_ON_RESTORE' | 'SAVED' | 'DAY_ROLLOVER';

/* ============================================================================
 * 7. UI SNAPSHOT  (replay → out/snapshot.json → React panel). Read-only.
 * ==========================================================================*/

export interface EntryBlockReason {
  scope: 'GLOBAL' | 'TICKER';
  ticker?: Ticker;
  code: ReasonCode;
  message: string;           // human readable, produced by engine (UI never derives logic)
}

export interface Snapshot {
  schemaVersion: 1;
  generatedAtMs: Ms;
  source: { fixture: string; engineVersion: string };
  mode: Mode;
  riskHalt: { halted: boolean; atMs: Ms | null; lossCents: Cents | null; thresholdCents: Cents };
  recovery: { resumeRequired: boolean; reason: string | null };
  entryBlockReasons: EntryBlockReason[];
  cash: {
    cashCents: Cents; reservedCents: Cents; freeCents: Cents;
    openingCashDCents: Cents; perBuyLimitCents: Cents;
    grossBuySpendTodayCents: Cents; dailyGrossBuyCapCents: Cents;
  };
  quota: { filledBuysToday: number; pendingEntrySlots: number; max: 100 };
  exposure: {
    totalCents: Cents; totalCapCents: Cents;
    byGame: { gameId: GameId; cents: Cents; capCents: Cents }[];
    activeSlots: number; maxSlots: 20;
  };
  loss: { E0: Cents; F: Cents; C: Cents; L: Cents | null; dailyLossCents: Cents | null; haltThresholdCents: Cents };
  positions: {
    ticker: Ticker; gameId: GameId; heldQty: Qty; entryQty: Qty;
    stopRef: { proceedsCents: Cents; qty: Qty; perContractCents: number }; // perContract for display only
    lastMark: { proceedsCents: Cents; qty: Qty; perContractCents: number; bookId: string; fresh: boolean } | null;
    exitState: ExitState; soldQty: Qty;
  }[];
  openIntents: {
    intentId: string; orderId: string; side: Side; ticker: Ticker;
    status: IntentStatus; plannedQty: Qty; verifiedFilledQty: Qty; reservedRemainingCents: Cents;
  }[];
  commands: Command[];       // full command trace of the replay
  audit: AuditEntry[];       // full audit trace of the replay
}
