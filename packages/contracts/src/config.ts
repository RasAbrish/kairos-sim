/**
 * Mock risk profile — page 2 of the brief is authoritative.
 * All derived limits are computed in integer cents with floor() unless noted.
 */
export interface RiskConfig {
  openingCashDCents: number;          // 50_000  ($500, frozen daily)
  openingEquityE0Cents: number;       // 50_000  ($500, frozen daily)
  maxBuyDebitBps: number;             // 100 bps = 1% of D, fee-inclusive
  lossHaltBps: number;                // 500 bps = 5% of E0 — EQUALITY TRIGGERS
  totalExposureCapBps: number;        // 2000 bps = 20% of E0
  perGameExposureCapBps: number;      // 200 bps = 2% of E0
  maxContractSlots: number;           // 20
  maxFilledBuyOrdersPerDay: number;   // 100
  armWindowMs: number;                // 60_000 (crossing exactly at expiry is VALID)
  cooldownMs: number;                 // 60_000
  maxTradeAgeMs: number;              // 2_000
  maxBookAgeMs: number;               // 2_000
  entryLowMaxCents: number;           // 79  (arm when trade ≤ 79)
  entryCrossCents: number;            // 80  (cross when prev < 80 and now ≥ 80)
  buyLimitCapCents: number;           // 80  (IOC buy capped at 80¢)
  sellFloorOffsetCents: number;       // 2   (sell limit = max(1, bestYesBid − 2))
  sellDepthOffsetCents: number;       // 2   (entry sell-depth guard band)
  exitRetryMinMs: number;             // 2_000
  feeCentsPerContract: number;        // 1   (mock rule, each side)
  /**
   * OPEN QUESTION Q1: the brief mentions "remaining gross daily spending" but gives no cap.
   * Default = maxFilledBuyOrdersPerDay × per-buy limit = 100 × 1% × D = D.
   */
  dailyGrossBuyCapCents: number | 'DERIVED';
}

export const DEFAULT_CONFIG: RiskConfig = {
  openingCashDCents: 50_000,
  openingEquityE0Cents: 50_000,
  maxBuyDebitBps: 100,
  lossHaltBps: 500,
  totalExposureCapBps: 2_000,
  perGameExposureCapBps: 200,
  maxContractSlots: 20,
  maxFilledBuyOrdersPerDay: 100,
  armWindowMs: 60_000,
  cooldownMs: 60_000,
  maxTradeAgeMs: 2_000,
  maxBookAgeMs: 2_000,
  entryLowMaxCents: 79,
  entryCrossCents: 80,
  buyLimitCapCents: 80,
  sellFloorOffsetCents: 2,
  sellDepthOffsetCents: 2,
  exitRetryMinMs: 2_000,
  feeCentsPerContract: 1,
  dailyGrossBuyCapCents: 'DERIVED',
};

/** bps helper — integer math only. floor((base * bps) / 10_000) */
export const bps = (baseCents: number, bpsValue: number): number =>
  Math.floor((baseCents * bpsValue) / 10_000);

/* Derived for D = E0 = 50_000:
 *   perBuyLimit      = 500     ($5.00)
 *   lossHaltThreshold= 2_500   ($25.00)  → halt when dailyLoss >= 2_500
 *   totalExposureCap = 10_000  ($100.00)
 *   perGameCap       = 1_000   ($10.00)
 *   dailyGrossBuyCap = 50_000  (derived, see Q1)
 */
