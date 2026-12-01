import type { AuditEntry, Command, Snapshot } from '@kairos/contracts';

/** What the detail sheet shows: a row is referenced by its id, so links between rows stay valid. */
export type Selection =
  | { kind: 'position'; ticker: string }
  | { kind: 'intent'; intentId: string }
  | { kind: 'audit'; seq: number }
  | { kind: 'command'; commandId: string };

export type Position = Snapshot['positions'][number];
export type Intent = Snapshot['openIntents'][number];

/*
 * Pure lookups over the snapshot. They only cross-reference ids the engine already exported
 * (ticker, orderId, intentId, eventId); they never re-derive engine decisions.
 */

const auditOrderId = (a: AuditEntry): string | null => (typeof a.detail.orderId === 'string' ? a.detail.orderId : null);

/** Every order id that belongs to a ticker (from PLACE_ORDER commands and open intents). */
export function ordersForTicker(s: Snapshot, ticker: string): Set<string> {
  const ids = new Set<string>();
  for (const c of s.commands) if (c.type === 'PLACE_ORDER' && c.ticker === ticker) ids.add(c.orderId);
  for (const i of s.openIntents) if (i.ticker === ticker) ids.add(i.orderId);
  return ids;
}

export const commandsForOrders = (s: Snapshot, orderIds: Set<string>): Command[] =>
  s.commands.filter((c) => orderIds.has(c.orderId));

export const auditForTicker = (s: Snapshot, ticker: string): AuditEntry[] => s.audit.filter((a) => a.ticker === ticker);

/** Audit entries about one order: by its order id in the detail, or by its intent id. */
export function auditForOrder(s: Snapshot, orderId: string, intentId: string | null): AuditEntry[] {
  return s.audit.filter((a) => auditOrderId(a) === orderId || (intentId !== null && a.intentId === intentId));
}

export const intentIdOfOrder = (s: Snapshot, orderId: string): string | null => {
  for (const c of s.commands) if (c.type === 'PLACE_ORDER' && c.orderId === orderId) return c.intentId;
  return s.openIntents.find((i) => i.orderId === orderId)?.intentId ?? null;
};

/** Commands and other audit entries linked to one audit entry (same order, intent or input event). */
export function relatedToAudit(s: Snapshot, a: AuditEntry): { commands: Command[]; audit: AuditEntry[] } {
  const orderId = auditOrderId(a);
  const commands = s.commands.filter(
    (c) =>
      (orderId !== null && c.orderId === orderId) ||
      (a.intentId !== undefined && 'intentId' in c && c.intentId === a.intentId),
  );
  const audit = s.audit.filter(
    (o) =>
      o.seq !== a.seq &&
      ((a.eventId !== undefined && o.eventId === a.eventId) ||
        (orderId !== null && auditOrderId(o) === orderId) ||
        (a.intentId !== undefined && o.intentId === a.intentId)),
  );
  return { commands, audit };
}

export function findSelected(s: Snapshot, sel: Selection) {
  switch (sel.kind) {
    case 'position':
      return s.positions.find((p) => p.ticker === sel.ticker) ?? null;
    case 'intent':
      return s.openIntents.find((i) => i.intentId === sel.intentId) ?? null;
    case 'audit':
      return s.audit.find((a) => a.seq === sel.seq) ?? null;
    case 'command':
      return s.commands.find((c) => c.commandId === sel.commandId) ?? null;
  }
}
