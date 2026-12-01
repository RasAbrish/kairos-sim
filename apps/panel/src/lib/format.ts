/*
 * All money / time formatting in one place (10-ui-panel-spec). Money arrives as integer cents and is
 * formatted with integer arithmetic; the only division is the display-only per-contract price.
 */

/** 48600 → "$486.00", -150 → "−$1.50". */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  const dollars = Math.trunc(abs / 100).toLocaleString('en-US');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

/** 79 → "79.00¢" (display only). */
export const formatPerContract = (cents: number): string => `${cents.toFixed(2)}¢`;

/** epoch ms → "12:00:40 UTC". */
export const formatUtcTime = (ms: number): string => `${new Date(ms).toISOString().slice(11, 19)} UTC`;

/** epoch ms → "12:00:40.500" (audit precision, UTC). */
export const formatUtcMillis = (ms: number): string => new Date(ms).toISOString().slice(11, 23);

/** Progress percentage, clamped to [0, 100]. */
export const percent = (value: number, max: number): number =>
  max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
