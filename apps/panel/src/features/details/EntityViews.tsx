// Detail views for positions and open intents.
import type { Snapshot } from '@kairos/contracts';
import { StatusPill } from '@/components/ui/badge';
import { formatCents, formatPerContract } from '@/lib/format';
import { exitOutlined, exitTone, intentTone } from '@/lib/status';
import { AuditList, CommandList, FieldList, Mono, type Navigate, RawJson, Ref, Section } from './DetailParts';
import {
  auditForOrder,
  auditForTicker,
  commandsForOrders,
  type Intent,
  ordersForTicker,
  type Position,
} from './related';
import type { View } from './views-shared';

export function positionView(s: Snapshot, p: Position, go: Navigate): View {
  const orders = ordersForTicker(s, p.ticker);
  const intents = s.openIntents.filter((i) => i.ticker === p.ticker);
  return {
    title: `Position ${p.ticker}`,
    description: `Game ${p.gameId} · everything the engine recorded for this contract`,
    badge: (
      <StatusPill tone={exitTone[p.exitState]} outline={exitOutlined(p.exitState)}>
        {p.exitState}
      </StatusPill>
    ),
    body: (
      <>
        <FieldList
          fields={[
            ['Held qty', <Mono key="h">{p.heldQty}</Mono>],
            ['Entry qty / sold', <Mono key="e">{`${p.entryQty} / ${p.soldQty}`}</Mono>],
            [
              'Stop ref (B_entry)',
              <Mono key="s">
                {formatPerContract(p.stopRef.perContractCents)}{' '}
                <span className="text-subtle-foreground">
                  = {p.stopRef.proceedsCents}¢ / {p.stopRef.qty}
                </span>
              </Mono>,
            ],
            [
              'Last mark',
              p.lastMark === null ? (
                <span key="m" className="text-subtle-foreground">
                  no book
                </span>
              ) : (
                <Mono key="m">
                  {formatPerContract(p.lastMark.perContractCents)}{' '}
                  <span className="text-subtle-foreground">
                    = {p.lastMark.proceedsCents}¢ / {p.lastMark.qty} · {p.lastMark.bookId} ·{' '}
                    {p.lastMark.fresh ? 'fresh' : 'stale'}
                  </span>
                </Mono>
              ),
            ],
          ]}
        />
        <Section title="Open intents" count={intents.length}>
          {intents.length === 0 ? (
            <p className="text-[13px] text-subtle-foreground">None.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {intents.map((i) => (
                <Ref key={i.intentId} onClick={() => go({ kind: 'intent', intentId: i.intentId })}>
                  {i.intentId} · {i.side} · {i.status}
                </Ref>
              ))}
            </div>
          )}
        </Section>
        <Section title="Commands" count={commandsForOrders(s, orders).length}>
          <CommandList commands={commandsForOrders(s, orders)} go={go} />
        </Section>
        <Section title="Audit timeline" count={auditForTicker(s, p.ticker).length}>
          <AuditList entries={auditForTicker(s, p.ticker)} go={go} />
        </Section>
        <RawJson value={p} />
      </>
    ),
  };
}

export function intentView(s: Snapshot, i: Intent, go: Navigate): View {
  const commands = commandsForOrders(s, new Set([i.orderId]));
  const audit = auditForOrder(s, i.orderId, i.intentId);
  return {
    title: `Intent ${i.intentId}`,
    description: `${i.side} order ${i.orderId} on ${i.ticker}`,
    badge: <StatusPill tone={intentTone[i.status]}>{i.status}</StatusPill>,
    body: (
      <>
        <FieldList
          fields={[
            ['Order', <Mono key="o">{i.orderId}</Mono>],
            [
              'Ticker',
              <Ref key="t" onClick={() => go({ kind: 'position', ticker: i.ticker })}>
                {i.ticker}
              </Ref>,
            ],
            ['Side', i.side],
            ['Planned / verified filled', <Mono key="q">{`${i.plannedQty} / ${i.verifiedFilledQty}`}</Mono>],
            ['Reserved remaining', <Mono key="r">{formatCents(i.reservedRemainingCents)}</Mono>],
          ]}
        />
        <Section title="Commands for this order" count={commands.length}>
          <CommandList commands={commands} go={go} />
        </Section>
        <Section title="Audit for this order" count={audit.length}>
          <AuditList entries={audit} go={go} />
        </Section>
        <RawJson value={i} />
      </>
    ),
  };
}
