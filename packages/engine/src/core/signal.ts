import type { InfoCode, Ms, ReasonCode, RiskConfig, SignalState, Ticker, TradeEvent } from '@kairos/contracts';

/**
 * Per-ticker entry signal (05 §5.1). Pure. Only ACCEPTED trades reach onTrade (hygiene runs first),
 * so duplicate / replayed / out-of-order / stale / future trades can never arm or cross (R-SIG-05).
 */

export type SignalCode = Extract<
  ReasonCode | InfoCode,
  | 'STARTUP_HIGH'
  | 'NOT_ARMED'
  | 'ARM_EXPIRED'
  | 'SIGNAL_CONSUMED'
  | 'COOLDOWN_ACTIVE'
  | 'NEEDS_NEW_LOW'
  | 'ARMED'
  | 'ARM_RENEWED'
  | 'CROSSING'
>;

export interface SignalStep {
  signal: SignalState;
  /** true exactly once per arm: the caller must run admission (and the arm is now CONSUMED). */
  crossing: boolean;
  audit: { code: SignalCode; detail: Record<string, number | null> } | null;
}

export function initialSignal(ticker: Ticker): SignalState {
  return {
    ticker,
    phase: 'IDLE',
    lastTradePriceCents: null,
    lastTradeExecutedAtMs: null,
    armedAtMs: null,
    armExpiresAtMs: null,
    cooldownUntilMs: null,
    needsNewLow: false,
  };
}

/** R-SIG-07: COOLDOWN ends once now ≥ cooldownUntil. needsNewLow stays set until a new qualifying low. */
export function expireCooldown(signal: SignalState, now: Ms): SignalState {
  if (signal.phase !== 'COOLDOWN' || signal.cooldownUntilMs === null || now < signal.cooldownUntilMs) return signal;
  return { ...signal, phase: 'IDLE' };
}

/**
 * R-SIG-06 / R-SIG-07: start a 60 s cooldown (after a skip, a confirmed unsuccessful attempt, or a closed
 * position). The consumed arm is discarded; re-entry needs a NEW low executed at/after cooldownUntil (A3).
 */
export function startCooldown(signal: SignalState, now: Ms, config: RiskConfig): SignalState {
  return {
    ...signal,
    phase: 'COOLDOWN',
    armedAtMs: null,
    armExpiresAtMs: null,
    cooldownUntilMs: now + config.cooldownMs,
    needsNewLow: true,
  };
}

const step = (
  signal: SignalState,
  code: SignalCode | null,
  detail: Record<string, number | null> = {},
  crossing = false,
): SignalStep => ({ signal, crossing, audit: code === null ? null : { code, detail } });

function arm(signal: SignalState, executedAtMs: Ms, priceCents: number, config: RiskConfig): SignalStep {
  const armExpiresAtMs = executedAtMs + config.armWindowMs;
  // R-SIG-01: arm for 60 s from the trade's EXECUTION time.
  return step({ ...signal, phase: 'ARMED', armedAtMs: executedAtMs, armExpiresAtMs, needsNewLow: false }, 'ARMED', {
    priceCents,
    armExpiresAtMs,
  });
}

/** Apply one accepted trade to the ticker's signal. */
export function onTrade(prev: SignalState | undefined, trade: TradeEvent, config: RiskConfig, now: Ms): SignalStep {
  const base = prev ?? initialSignal(trade.ticker);
  const isFirstTrade = base.lastTradePriceCents === null;
  const prevPrice = base.lastTradePriceCents;
  const price = trade.priceCents;
  const at = trade.executedAtMs;
  const isLow = price <= config.entryLowMaxCents;
  const isHigh = price >= config.entryCrossCents;

  // Every accepted trade becomes the new "previous" price, whatever the phase.
  const s = { ...expireCooldown(base, now), lastTradePriceCents: price, lastTradeExecutedAtMs: at };

  // R-SIG-05: an already-high market at startup cannot trigger.
  if (isFirstTrade && isHigh) return step(s, 'STARTUP_HIGH', { priceCents: price });

  switch (s.phase) {
    case 'COOLDOWN': {
      // R-SIG-07: lows inside the cooldown do not count; crossings are blocked.
      if (isLow) return step(s, 'NEEDS_NEW_LOW', { priceCents: price, cooldownUntilMs: s.cooldownUntilMs });
      if (isHigh) return step(s, 'COOLDOWN_ACTIVE', { priceCents: price, cooldownUntilMs: s.cooldownUntilMs });
      return step(s, null);
    }
    case 'CONSUMED':
      // R-SIG-06: a consumed crossing cannot be revived; the intent/position machine owns the ticker now.
      return step(s, isHigh ? 'SIGNAL_CONSUMED' : null, { priceCents: price });
    case 'ARMED': {
      const expires = s.armExpiresAtMs ?? at;
      if (at > expires) {
        // R-SIG-04: window is inclusive; one ms past expiry is expired.
        const idle: SignalState = { ...s, phase: 'IDLE', armedAtMs: null, armExpiresAtMs: null };
        if (isLow) return arm(idle, at, price, config);
        return step(idle, isHigh ? 'ARM_EXPIRED' : null, { priceCents: price, armExpiresAtMs: expires });
      }
      if (isLow) {
        // R-SIG-02: a newer qualifying low renews the window (never shortens it).
        const armExpiresAtMs = Math.max(expires, at + config.armWindowMs);
        const armedAtMs = armExpiresAtMs - config.armWindowMs;
        return step({ ...s, armedAtMs, armExpiresAtMs }, 'ARM_RENEWED', { priceCents: price, armExpiresAtMs });
      }
      if (isHigh && prevPrice !== null && prevPrice < config.entryCrossCents) {
        // R-SIG-03: first crossing (prev < 80 → now ≥ 80) inside the window consumes the arm once.
        const consumed: SignalState = { ...s, phase: 'CONSUMED' };
        return step(consumed, 'CROSSING', { prevCents: prevPrice, nowCents: price, armExpiresAtMs: expires }, true);
      }
      return step(s, null);
    }
    case 'IDLE': {
      if (isLow) {
        // R-SIG-07 / A3: after a cooldown the new low must be executed at/after cooldownUntil.
        if (s.needsNewLow && s.cooldownUntilMs !== null && at < s.cooldownUntilMs) {
          return step(s, 'NEEDS_NEW_LOW', { priceCents: price, cooldownUntilMs: s.cooldownUntilMs });
        }
        return arm(s, at, price, config);
      }
      if (isHigh) return step(s, s.needsNewLow ? 'NEEDS_NEW_LOW' : 'NOT_ARMED', { priceCents: price });
      return step(s, null);
    }
  }
}
