import type { Mode } from '@kairos/contracts';

/**
 * Mode permission matrix (03-architecture §3.4): the single source of truth for what each mode may emit.
 * `riskHalt` is an overlay applied by admission (it removes BUY in every mode), not a mode.
 * Operator transitions (PAUSE / STOP / RESUME) are added in P5.
 */
export type ModeAction = 'BUY' | 'SELL' | 'CANCEL' | 'RECONCILE';

const MATRIX: Readonly<Record<Mode, Readonly<Record<ModeAction, boolean>>>> = {
  // R-MOD-01: guarded buys + verified exits + cancels
  LIVE: { BUY: true, SELL: true, CANCEL: true, RECONCILE: true },
  // R-MOD-02: no buys; cancels pending buys; continues approved exits
  EXIT_ONLY: { BUY: false, SELL: true, CANCEL: true, RECONCILE: true },
  // R-MOD-05: only cancel/reconcile existing orders
  STOPPING: { BUY: false, SELL: false, CANCEL: true, RECONCILE: true },
  // R-MOD-03: no write commands at all (not even cancel); reconcile is a read
  OFF: { BUY: false, SELL: false, CANCEL: false, RECONCILE: true },
  // R-MOD-04: never emits PRODUCTION writes (demo-ledger trading is not implemented, A13)
  DEMO: { BUY: false, SELL: false, CANCEL: false, RECONCILE: true },
};

export const permits = (mode: Mode, action: ModeAction): boolean => MATRIX[mode][action];
