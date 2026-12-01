import type { z } from 'zod';
import type { RiskConfig } from '../config.ts';
import type * as T from '../types.ts';
import type { AUDIT_KINDS, AuditEntrySchema, HandleResultSchema, INFO_CODES, REASON_CODES } from './audit.ts';
import type { CommandSchema, PlaceOrderCommandSchema } from './commands.ts';
import type { EngineEventSchema, FillEventSchema, OrderOutcomeEventSchema, TradeEventSchema } from './events.ts';
import type { RiskConfigSchema } from './fixtures.ts';
import type { SnapshotSchema } from './snapshot.ts';
import type { EngineStateSchema, OrderIntentSchema, PositionSchema } from './state.ts';

/**
 * Compile-time drift guard: every schema's parsed output must be mutually assignable with the
 * authoritative type in types.ts / config.ts (under exactOptionalPropertyTypes). If someone edits
 * a type or a schema without the other, `pnpm typecheck` fails here. No runtime code.
 */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<C extends true> = C;
type Out<S extends z.ZodType> = z.output<S>;

export type ContractDriftChecks = [
  Assert<Same<Out<typeof TradeEventSchema>, T.TradeEvent>>,
  Assert<Same<Out<typeof FillEventSchema>, T.FillEvent>>,
  Assert<Same<Out<typeof OrderOutcomeEventSchema>, T.OrderOutcomeEvent>>,
  Assert<Same<Out<typeof EngineEventSchema>, T.EngineEvent>>,
  Assert<Same<Out<typeof PlaceOrderCommandSchema>, T.PlaceOrderCommand>>,
  Assert<Same<Out<typeof CommandSchema>, T.Command>>,
  Assert<Same<Out<typeof OrderIntentSchema>, T.OrderIntent>>,
  Assert<Same<Out<typeof PositionSchema>, T.Position>>,
  Assert<Same<Out<typeof EngineStateSchema>, T.EngineState>>,
  Assert<Same<Out<typeof AuditEntrySchema>, T.AuditEntry>>,
  Assert<Same<Out<typeof HandleResultSchema>, T.HandleResult>>,
  Assert<Same<Out<typeof SnapshotSchema>, T.Snapshot>>,
  Assert<Same<Out<typeof RiskConfigSchema>, RiskConfig>>,
  Assert<Same<(typeof REASON_CODES)[number], T.ReasonCode>>,
  Assert<Same<(typeof INFO_CODES)[number], T.InfoCode>>,
  Assert<Same<(typeof AUDIT_KINDS)[number], T.AuditKind>>,
];
