import { bps, type Cents, type DayBaseline, type RiskConfig } from '@kairos/contracts';

/** Limits derived from the frozen day baseline (D, E0). Integer cents, floor() via bps(). */
export interface DayLimits {
  perBuyLimitCents: Cents;
  lossHaltThresholdCents: Cents;
  totalExposureCapCents: Cents;
  perGameCapCents: Cents;
  dailyGrossBuyCapCents: Cents;
  /** fee-inclusive worst-case debit of one contract: buy cap + fee = 81¢ */
  maxDebitPerContractCents: Cents;
}

/**
 * R-ENT-09: D and E0 come from the frozen day baseline, never from current cash, so deposits,
 * sales and fee reconciliation cannot change the per-buy allocation or the caps during the day.
 */
export function dayLimits(day: Pick<DayBaseline, 'openingCashD' | 'openingEquityE0'>, config: RiskConfig): DayLimits {
  const perBuyLimitCents = bps(day.openingCashD, config.maxBuyDebitBps);
  return {
    perBuyLimitCents,
    lossHaltThresholdCents: bps(day.openingEquityE0, config.lossHaltBps),
    totalExposureCapCents: bps(day.openingEquityE0, config.totalExposureCapBps),
    perGameCapCents: bps(day.openingEquityE0, config.perGameExposureCapBps),
    // A4 / Q1: the brief names a daily gross-spend limit but gives no number; default 100 × per-buy limit.
    dailyGrossBuyCapCents:
      config.dailyGrossBuyCapCents === 'DERIVED'
        ? config.maxFilledBuyOrdersPerDay * perBuyLimitCents
        : config.dailyGrossBuyCapCents,
    maxDebitPerContractCents: config.buyLimitCapCents + config.feeCentsPerContract,
  };
}
