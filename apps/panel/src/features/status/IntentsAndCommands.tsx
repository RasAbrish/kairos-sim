import type { Command, Snapshot } from '@kairos/contracts';
import {
  createColumnHelper,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { useState } from 'react';
import { StatusPill } from '@/components/ui/badge';
import type { Selection } from '@/features/details/related';
import { formatCents, formatUtcMillis } from '@/lib/format';
import { intentTone } from '@/lib/status';
import { DataTable } from './DataTable';

type IntentRow = Snapshot['openIntents'][number];
const ic = createColumnHelper<IntentRow>();
const numeric = { numeric: true };

const intentColumns = [
  ic.accessor('intentId', { header: 'Intent', cell: (c) => <span className="num">{c.getValue()}</span> }),
  ic.accessor('orderId', { header: 'Order', cell: (c) => <span className="num">{c.getValue()}</span> }),
  ic.accessor('side', { header: 'Side' }),
  ic.accessor('ticker', { header: 'Ticker', cell: (c) => <span className="num">{c.getValue()}</span> }),
  ic.accessor('status', {
    header: 'Status',
    cell: (c) => <StatusPill tone={intentTone[c.getValue()]}>{c.getValue()}</StatusPill>,
  }),
  ic.accessor('plannedQty', { header: 'Planned', meta: numeric }),
  ic.accessor('verifiedFilledQty', { header: 'Verified filled', meta: numeric }),
  ic.accessor('reservedRemainingCents', { header: 'Reserved', meta: numeric, cell: (c) => formatCents(c.getValue()) }),
];

export function IntentsTable({
  snapshot,
  selection,
  onSelect,
}: {
  snapshot: Snapshot;
  selection: Selection | null;
  onSelect: (s: Selection) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data: snapshot.openIntents,
    columns: intentColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });
  return (
    <DataTable
      table={table}
      empty="No open intents."
      paginate
      noun="intents"
      onRowClick={(r) => onSelect({ kind: 'intent', intentId: r.intentId })}
      isSelected={(r) => selection?.kind === 'intent' && selection.intentId === r.intentId}
      rowLabel={(r) => `intent ${r.intentId}`}
    />
  );
}

const cc = createColumnHelper<Command>();
const isWrite = (c: Command) => c.type !== 'RECONCILE_ORDER';

const commandColumns = [
  cc.accessor('issuedAtMs', { header: 'Issued (UTC)', meta: numeric, cell: (c) => formatUtcMillis(c.getValue()) }),
  cc.accessor('type', {
    header: 'Command',
    cell: (c) => (
      <span className="inline-flex items-center gap-2">
        <span className={isWrite(c.row.original) ? 'font-semibold' : 'text-muted-foreground'}>{c.getValue()}</span>
        <StatusPill tone={isWrite(c.row.original) ? 'warn' : 'neutral'}>
          {isWrite(c.row.original) ? 'write' : 'read-only'}
        </StatusPill>
      </span>
    ),
  }),
  cc.accessor('commandId', { header: 'Id', cell: (c) => <span className="num">{c.getValue()}</span> }),
  cc.accessor('orderId', { header: 'Order', cell: (c) => <span className="num">{c.getValue()}</span> }),
  cc.accessor((c) => ('ledger' in c ? c.ledger : '-'), { id: 'ledger', header: 'Ledger' }),
  cc.accessor(
    (c) => (c.type === 'PLACE_ORDER' ? `${c.side} ${c.tif} ${c.ticker}` : c.type === 'CANCEL_ORDER' ? c.reason : ''),
    {
      id: 'what',
      header: 'Detail',
    },
  ),
  cc.accessor((c) => (c.type === 'PLACE_ORDER' ? c.qty : null), { id: 'qty', header: 'Qty', meta: numeric }),
  cc.accessor((c) => (c.type === 'PLACE_ORDER' ? c.limitPriceCents : null), {
    id: 'limit',
    header: 'Limit',
    meta: numeric,
    cell: (c) => (c.getValue() === null ? '' : `${c.getValue()}¢`),
  }),
];

/** Every command the engine emitted (writes highlighted; RECONCILE is a read-only status query). */
export function CommandsTable({
  snapshot,
  selection,
  onSelect,
}: {
  snapshot: Snapshot;
  selection: Selection | null;
  onSelect: (s: Selection) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data: snapshot.commands,
    columns: commandColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 25 } },
  });
  return (
    <DataTable
      table={table}
      empty="No commands."
      paginate
      noun="commands"
      onRowClick={(r) => onSelect({ kind: 'command', commandId: r.commandId })}
      isSelected={(r) => selection?.kind === 'command' && selection.commandId === r.commandId}
      rowLabel={(r) => `command ${r.commandId}`}
    />
  );
}
