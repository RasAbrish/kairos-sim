import { DEFAULT_CONFIG, type EngineState, type RiskConfig } from '@kairos/contracts';
import {
  activeTickers,
  exposure,
  freeCashCents,
  isOpenIntent,
  pendingEntrySlots,
  remainingCents,
} from './core/ledger.ts';
import { dayLimits } from './core/limits.ts';

/**
 * Safety invariants (04-contracts §4.1), checked after EVERY handled event in tests and by the replay CLI
 * (exit code 2 on violation).
 * Throws with every violation listed, so a failing test says exactly which rule broke.
 */
export function assertInvariants(
  state: EngineState,
  config: RiskConfig = DEFAULT_CONFIG,
  opts: { openingCashD?: number } = {},
): void {
  const v: string[] = [];
  const check = (ok: boolean, msg: string) => {
    if (!ok) v.push(msg);
  };
  const ints: Array<[string, number]> = [
    ['cash', state.ledger.cashCents],
    ['F', state.ledger.externalNetFlowsCents],
    ['grossBuySpend', state.day.grossBuySpendCents],
    ['filledBuysToday', state.day.filledBuysToday],
  ];

  for (const r of Object.values(state.ledger.reservations)) {
    ints.push([`res ${r.intentId} max`, r.maxDebitCents], [`res ${r.intentId} consumed`, r.consumedCents]);
    check(r.consumedCents >= 0 && remainingCents(r) >= 0, `reservation ${r.intentId} remaining < 0`);
    const intent = state.intents[r.intentId];
    check(
      intent !== undefined && intent.side === 'BUY' && isOpenIntent(intent),
      `reservation ${r.intentId} without open BUY intent`,
    );
    check(!r.holdsEntrySlot || intent?.verifiedFilledQty === 0, `reservation ${r.intentId} holds a slot after a fill`);
  }
  for (const i of Object.values(state.intents)) {
    const hasRes = state.ledger.reservations[i.intentId] !== undefined;
    if (i.side === 'BUY')
      check(hasRes === isOpenIntent(i), `BUY intent ${i.intentId} (${i.status}) reservation mismatch`);
    check(i.verifiedFilledQty <= i.plannedQty, `intent ${i.intentId} over-filled`);
  }

  // R-LED-06: free cash never negative.
  check(freeCashCents(state) >= 0, `free cash ${freeCashCents(state)} < 0`);
  // R-ENT-06: quota and slots.
  const pending = pendingEntrySlots(state);
  check(
    state.day.filledBuysToday + pending <= config.maxFilledBuyOrdersPerDay,
    `filled ${state.day.filledBuysToday} + pending ${pending} > ${config.maxFilledBuyOrdersPerDay}`,
  );
  check(activeTickers(state).size <= config.maxContractSlots, `active slots ${activeTickers(state).size} > max`);

  // R-ENT-07: at most one open BUY intent per contract.
  const openBuys = new Map<string, number>();
  for (const i of Object.values(state.intents)) {
    if (i.side === 'BUY' && isOpenIntent(i)) openBuys.set(i.ticker, (openBuys.get(i.ticker) ?? 0) + 1);
  }
  for (const [t, n] of openBuys) check(n <= 1, `${n} open BUY intents on ${t}`);

  // Positions: owned within [0, entryQty]; in-flight sells never exceed owned (A15).
  for (const p of Object.values(state.positions)) {
    ints.push([`${p.ticker} owned`, p.ownedQty], [`${p.ticker} cost`, p.entryCostCents]);
    check(
      p.ownedQty >= 0 && p.ownedQty <= p.entryQty,
      `position ${p.ticker} owned ${p.ownedQty} outside [0, ${p.entryQty}]`,
    );
    const inFlight = Object.values(state.intents)
      .filter((i) => i.side === 'SELL' && i.ticker === p.ticker && isOpenIntent(i))
      .reduce((sum, i) => sum + i.plannedQty - i.verifiedFilledQty, 0);
    check(inFlight <= p.ownedQty, `position ${p.ticker} in-flight sells ${inFlight} > owned ${p.ownedQty}`);
  }

  // R-LED-05 / R-ENT-07: exposure caps (admission never exceeds them; nothing else raises exposure).
  const limits = dayLimits(state.day, config);
  const exp = exposure(state);
  check(exp.totalCents <= limits.totalExposureCapCents, `total exposure ${exp.totalCents} > cap`);
  for (const [g, c] of exp.byGame) check(c <= limits.perGameCapCents, `game ${g} exposure ${c} > cap`);

  // R-ENT-09: D frozen within the day.
  if (opts.openingCashD !== undefined) check(state.day.openingCashD === opts.openingCashD, 'openingCashD changed');
  // R-EVT-05: a fill is applied at most once.
  check(new Set(state.streams.appliedFillIds).size === state.streams.appliedFillIds.length, 'duplicate appliedFillIds');
  for (const [name, n] of ints) check(Number.isInteger(n), `${name} is not an integer (${n})`);

  if (v.length > 0) throw new Error(`Invariant violation(s):\n - ${v.join('\n - ')}`);
}
