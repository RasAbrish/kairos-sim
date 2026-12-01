import type { AuditEntry, Command } from '@kairos/contracts';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { CodeChip, StatusPill } from '@/components/ui/badge';
import { formatUtcMillis } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Selection } from './related';

export type Navigate = (sel: Selection) => void;

/** Label / value grid (two columns on wide sheets). */
export function FieldList({ fields }: { fields: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-[8px] bg-card-2 p-4 shadow-[0_0_0_1px_var(--border)] sm:grid-cols-2">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[11.5px] text-subtle-foreground uppercase tracking-[0.04em]">{label}</dt>
          <dd className="mt-0.5 break-words text-[13.5px]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const Mono = ({ children, muted = false }: { children: ReactNode; muted?: boolean }) => (
  <span className={cn('num', muted && 'text-muted-foreground')}>{children}</span>
);

export function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-baseline gap-2 font-medium text-[13.5px]">
        {title}
        {count !== undefined && <span className="num text-[12px] text-subtle-foreground">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function LinkRow({ onClick, children, label }: { onClick: () => void; children: ReactNode; label: string }) {
  return (
    <li>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className="group flex w-full cursor-pointer items-center gap-3 rounded-[6px] px-2.5 py-2 text-left outline-none transition-colors duration-150 hover:bg-[var(--hover)] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">{children}</span>
        <ChevronRight className="size-3.5 shrink-0 text-subtle-foreground group-hover:text-foreground" />
      </button>
    </li>
  );
}

const listClass = 'grid divide-y divide-[var(--border)] rounded-[8px] shadow-[0_0_0_1px_var(--border)]';
const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-[8px] px-3 py-2.5 text-[13px] text-subtle-foreground shadow-[0_0_0_1px_var(--border)]">
    {children}
  </p>
);

/** Chronological audit entries; each opens its own detail. */
export function AuditList({ entries, go }: { entries: AuditEntry[]; go: Navigate }) {
  if (entries.length === 0) return <Empty>No linked audit entries.</Empty>;
  return (
    <ol className={listClass}>
      {entries.map((a) => (
        <LinkRow key={a.seq} label={`Audit #${a.seq} ${a.code}`} onClick={() => go({ kind: 'audit', seq: a.seq })}>
          <span className="num w-7 text-right text-[12px] text-subtle-foreground">#{a.seq}</span>
          <span className="num text-[12px] text-muted-foreground">{formatUtcMillis(a.atMs)}</span>
          <span className="text-[12px] text-muted-foreground">{a.kind}</span>
          <CodeChip>{a.code}</CodeChip>
        </LinkRow>
      ))}
    </ol>
  );
}

export const isWrite = (c: Command) => c.type !== 'RECONCILE_ORDER';

export function WriteTag({ command }: { command: Command }) {
  return (
    <StatusPill tone={isWrite(command) ? 'warn' : 'neutral'}>{isWrite(command) ? 'write' : 'read-only'}</StatusPill>
  );
}

export function commandSummary(c: Command): string {
  if (c.type === 'PLACE_ORDER') return `${c.side} ${c.qty} ${c.ticker} @ ${c.limitPriceCents}¢ ${c.tif}`;
  if (c.type === 'CANCEL_ORDER') return `cancel ${c.orderId} (${c.reason})`;
  return `status query for ${c.orderId}`;
}

export function CommandList({ commands, go }: { commands: Command[]; go: Navigate }) {
  if (commands.length === 0) return <Empty>No linked commands.</Empty>;
  return (
    <ol className={listClass}>
      {commands.map((c) => (
        <LinkRow
          key={c.commandId}
          label={`Command ${c.commandId}`}
          onClick={() => go({ kind: 'command', commandId: c.commandId })}
        >
          <span className="num text-[12px] text-muted-foreground">{formatUtcMillis(c.issuedAtMs)}</span>
          <span className="num text-[12.5px]">{c.commandId}</span>
          <span className="text-[12.5px] font-medium">{c.type}</span>
          <span className="num text-[12px] text-muted-foreground">{commandSummary(c)}</span>
        </LinkRow>
      ))}
    </ol>
  );
}

/** Link chip to another row (order → intent, ticker → position…). */
export function Ref({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="num cursor-pointer text-[var(--link)] underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

/** The exact exported JSON of the row, collapsed by default. */
export function RawJson({ value }: { value: unknown }) {
  return (
    <details className="group mt-6 rounded-[8px] shadow-[0_0_0_1px_var(--border)]">
      <summary className="cursor-pointer select-none px-3 py-2 text-[12.5px] text-muted-foreground hover:text-foreground">
        Raw snapshot JSON
      </summary>
      <pre className="num overflow-x-auto border-border border-t px-3 py-2.5 text-[12px] leading-5">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}
