import type { ExitState, IntentStatus, Mode } from '@kairos/contracts';

/** Semantic status tones (10-ui-panel-spec "Semantic status colors"), mapped to --status-* tokens. */
export type Tone = 'live' | 'warn' | 'stopping' | 'off' | 'demo' | 'danger' | 'info' | 'neutral';

export const modeTone: Record<Mode, Tone> = {
  LIVE: 'live',
  EXIT_ONLY: 'warn',
  STOPPING: 'stopping',
  OFF: 'off',
  DEMO: 'demo',
};

export const exitTone: Record<ExitState, Tone> = {
  WATCHING: 'neutral',
  LATCHED: 'danger',
  SELL_PENDING: 'info',
  SELL_UNKNOWN: 'danger',
  RETRY_WAIT: 'warn',
  BLOCKED_NO_BIDS: 'warn',
  BLOCKED_STALE_BOOK: 'warn',
  CLOSED: 'off',
};

/** Outline style for the unresolved states (SELL_UNKNOWN, BLOCKED_*), per the spec table. */
export const exitOutlined = (s: ExitState): boolean => s === 'SELL_UNKNOWN' || s.startsWith('BLOCKED_');

export const intentTone: Record<IntentStatus, Tone> = {
  PENDING_SUBMIT: 'info',
  SUBMITTED: 'info',
  UNKNOWN: 'danger',
  TERMINAL_AWAITING_FILLS: 'warn',
  CLOSED: 'off',
};
