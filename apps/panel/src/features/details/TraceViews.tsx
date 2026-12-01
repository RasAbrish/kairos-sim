// Detail views for audit entries and commands.
import type { AuditEntry, Command, Snapshot } from '@kairos/contracts';
import type { ReactNode } from 'react';
import { CodeChip } from '@/components/ui/badge';
import { formatUtcMillis } from '@/lib/format';
import {
  AuditList,
  CommandList,
  commandSummary,
  FieldList,
  Mono,
  type Navigate,
  RawJson,
  Ref,
  Section,
  WriteTag,
} from './DetailParts';
import { auditForOrder, commandsForOrders, intentIdOfOrder, relatedToAudit } from './related';
import type { View } from './views-shared';

export function auditView(s: Snapshot, a: AuditEntry, go: Navigate): View {
  const rel = relatedToAudit(s, a);
  const hasPosition = a.ticker !== undefined && s.positions.some((p) => p.ticker === a.ticker);
  const intentOpen = a.intentId !== undefined && s.openIntents.some((i) => i.intentId === a.intentId);
  const detail = Object.entries(a.detail);
  return {
    title: `Audit #${a.seq}`,
    description: `${a.kind} at ${formatUtcMillis(a.atMs)} UTC`,
    badge: <CodeChip>{a.code}</CodeChip>,
    body: (
      <>
        <FieldList
          fields={[
            ['Kind', a.kind],
            ['Code', <CodeChip key="c">{a.code}</CodeChip>],
            [
              'Ticker',
              a.ticker === undefined ? (
                '-'
              ) : hasPosition ? (
                <Ref key="t" onClick={() => go({ kind: 'position', ticker: a.ticker ?? '' })}>
                  {a.ticker}
                </Ref>
              ) : (
                <Mono key="t">{a.ticker}</Mono>
              ),
            ],
            [
              'Intent',
              a.intentId === undefined ? (
                '-'
              ) : intentOpen ? (
                <Ref key="i" onClick={() => go({ kind: 'intent', intentId: a.intentId ?? '' })}>
                  {a.intentId}
                </Ref>
              ) : (
                <Mono key="i">{a.intentId}</Mono>
              ),
            ],
            ['Input event', <Mono key="e">{a.eventId ?? '-'}</Mono>],
            ['Time (UTC)', <Mono key="at">{formatUtcMillis(a.atMs)}</Mono>],
          ]}
        />
        <Section title="Detail" count={detail.length}>
          {detail.length === 0 ? (
            <p className="text-[13px] text-subtle-foreground">No detail fields.</p>
          ) : (
            <FieldList fields={detail.map(([k, v]) => [k, <Mono key={k}>{String(v)}</Mono>])} />
          )}
        </Section>
        <Section title="Linked commands" count={rel.commands.length}>
          <CommandList commands={rel.commands} go={go} />
        </Section>
        <Section title="Linked audit entries" count={rel.audit.length}>
          <AuditList entries={rel.audit} go={go} />
        </Section>
        <RawJson value={a} />
      </>
    ),
  };
}

export function commandView(s: Snapshot, c: Command, go: Navigate): View {
  const intentId = 'intentId' in c ? c.intentId : intentIdOfOrder(s, c.orderId);
  const others = commandsForOrders(s, new Set([c.orderId])).filter((o) => o.commandId !== c.commandId);
  const audit = auditForOrder(s, c.orderId, intentId);
  const intentOpen = intentId !== null && s.openIntents.some((i) => i.intentId === intentId);
  const fields: [string, ReactNode][] = [
    ['Type', c.type],
    ['Summary', <Mono key="s">{commandSummary(c)}</Mono>],
    ['Order', <Mono key="o">{c.orderId}</Mono>],
    [
      'Intent',
      intentId === null ? (
        '-'
      ) : intentOpen ? (
        <Ref key="i" onClick={() => go({ kind: 'intent', intentId })}>
          {intentId}
        </Ref>
      ) : (
        <Mono key="i">{intentId}</Mono>
      ),
    ],
    ['Issued (UTC)', <Mono key="t">{formatUtcMillis(c.issuedAtMs)}</Mono>],
  ];
  if ('ledger' in c) fields.push(['Ledger', c.ledger]);
  if (c.type === 'PLACE_ORDER')
    fields.push(
      [
        'Ticker / game',
        <Ref key="tk" onClick={() => go({ kind: 'position', ticker: c.ticker })}>{`${c.ticker} · ${c.gameId}`}</Ref>,
      ],
      ['Side / TIF', `${c.side} · ${c.tif}`],
      ['Qty', <Mono key="q">{c.qty}</Mono>],
      ['Limit price', <Mono key="l">{`${c.limitPriceCents}¢`}</Mono>],
    );
  if (c.type === 'CANCEL_ORDER') fields.push(['Reason', <CodeChip key="r">{c.reason}</CodeChip>]);
  return {
    title: `Command ${c.commandId}`,
    description:
      c.type === 'RECONCILE_ORDER'
        ? 'Read-only status query sent to the simulated exchange'
        : 'Write sent to the simulated exchange adapter',
    badge: <WriteTag command={c} />,
    body: (
      <>
        <FieldList fields={fields} />
        <Section title="Other commands for this order" count={others.length}>
          <CommandList commands={others} go={go} />
        </Section>
        <Section title="Audit for this order" count={audit.length}>
          <AuditList entries={audit} go={go} />
        </Section>
        <RawJson value={c} />
      </>
    ),
  };
}
