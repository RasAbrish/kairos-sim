import type { Ms, ReasonCode } from '@kairos/contracts';

/** 'HH:MM:SSZ' for an epoch-ms instant (UTC, deterministic). */
export const clockText = (ms: Ms): string => `${new Date(ms).toISOString().slice(11, 19)}Z`;

export type ReasonContext = Record<string, string | number | null | undefined>;

/**
 * Human-readable text for a reason code. The engine produces these messages so the read-only panel never
 * re-derives any rule (it only displays what the engine decided).
 */
export function reasonMessage(code: ReasonCode, ctx: ReasonContext = {}): string {
  switch (code) {
    case 'MODE_BLOCKS_BUY':
      return `Mode ${ctx.mode ?? '?'} blocks new buys`;
    case 'RISK_HALTED':
      return `Daily loss halt: loss ${ctx.lossCents ?? '?'}¢ ≥ threshold ${ctx.thresholdCents ?? '?'}¢; buys blocked until a new day`;
    case 'RECOVERY_RESUME_REQUIRED':
      return `Restarted from disk (${ctx.reason ?? 'restart'}); operator RESUME required before new entries`;
    case 'MISSING_DAY_BASELINE':
      return 'No verified day baseline (D, E0); entries blocked, exits continue';
    case 'DAILY_BUY_QUOTA':
      return `Filled buys ${ctx.filled ?? '?'} + pending ${ctx.pending ?? '?'} reached the daily maximum of ${ctx.max ?? 100}`;
    case 'SLOT_CAP':
      return `All ${ctx.max ?? 20} contract slots in use`;
    case 'UNKNOWN_ORDER_ON_CONTRACT':
      return `${ctx.side === 'SELL' ? 'Sell' : 'Buy'} ${ctx.orderId ?? ''} status UNKNOWN: re-entry${ctx.side === 'SELL' ? ' and further sells' : ''} blocked until reconciled`;
    case 'ACTIVE_INTENT_OR_POSITION':
      return 'Contract already has an open order or position (one per contract)';
    case 'COOLDOWN_ACTIVE':
      return `Cooldown until ${typeof ctx.until === 'number' ? clockText(ctx.until) : '?'}; a new ≤79¢ low is required`;
    default:
      return code.replaceAll('_', ' ').toLowerCase();
  }
}
