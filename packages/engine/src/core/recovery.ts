import type { Command, EngineState, IntentStatus, Ms } from '@kairos/contracts';
import { markSellUnknown } from './exit.ts';
import { nextCommandId } from './ids.ts';
import { withIntent } from './ledger.ts';
import { type AuditDraft, type Step, stepOf } from './step.ts';

/** Statuses whose venue outcome cannot be known after a restart. */
const OPEN_AT_RESTART: ReadonlySet<IntentStatus> = new Set(['PENDING_SUBMIT', 'SUBMITTED', 'UNKNOWN']);

/**
 * Restore pass after loading state from disk (03 §3.3 Persistence, 05 §5.6). Pure.
 *  - R-REC-02: every PENDING_SUBMIT / SUBMITTED / UNKNOWN intent becomes UNKNOWN. Nothing is ever resent;
 *    each gets one read-only RECONCILE_ORDER. Reservations, slots and exposure are kept (R-REC-01).
 *  - R-EXT-08: an unknown SELL keeps its position in SELL_UNKNOWN (no duplicate sells).
 *  - R-REC-03 / A12: a restart ALWAYS requires an explicit operator RESUME before new entries.
 *  - Risk halt, exit latches, stop references, books and signals are restored verbatim.
 */
export function restoreAfterRestart(loaded: EngineState, now: Ms): Step {
  let s = loaded;
  const audit: AuditDraft[] = [];
  const commands: Command[] = [];
  const open = Object.values(loaded.intents).filter((i) => OPEN_AT_RESTART.has(i.status));

  for (const intent of open) {
    const unknown = { ...intent, status: 'UNKNOWN' as const };
    s = withIntent(s, unknown);
    if (intent.side === 'SELL') s = markSellUnknown(s, unknown);
    const cmd = nextCommandId(s);
    s = cmd.state;
    commands.push({ type: 'RECONCILE_ORDER', commandId: cmd.commandId, orderId: intent.orderId, issuedAtMs: now });
    const base = { ticker: intent.ticker, intentId: intent.intentId };
    audit.push(
      {
        ...base,
        kind: 'RECOVERY',
        code: 'MARKED_UNKNOWN_ON_RESTORE',
        detail: { orderId: intent.orderId, previousStatus: intent.status, side: intent.side },
      },
      { ...base, kind: 'COMMAND', code: 'RECONCILE_REQUESTED', detail: { orderId: intent.orderId, write: false } },
    );
  }

  s = {
    ...s,
    recovery: { resumeRequired: true, reason: `restart: ${open.length} open order(s) marked UNKNOWN` },
  };
  audit.unshift({
    kind: 'RECOVERY',
    code: 'RESTORED_FROM_DISK',
    detail: { mode: s.mode, halted: s.riskHalt.halted, openOrdersMarkedUnknown: open.length, resumeRequired: true },
  });
  return stepOf(s, audit, commands);
}
