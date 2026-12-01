import type { Snapshot } from '@kairos/contracts';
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
import { Card, CardTitle } from '@/components/ui/card';
import type { Selection } from '@/features/details/related';
import { formatPerContract } from '@/lib/format';
import { exitOutlined, exitTone } from '@/lib/status';
import { DataTable } from './DataTable';

type Row = Snapshot['positions'][number];
const col = createColumnHelper<Row>();
const numeric = { numeric: true };

const columns = [
  col.accessor('ticker', { header: 'Ticker', cell: (c) => <span className="num font-medium">{c.getValue()}</span> }),
  col.accessor('gameId', {
    header: 'Game',
    cell: (c) => <span className="num text-muted-foreground">{c.getValue()}</span>,
  }),
  col.accessor('heldQty', { header: 'Held', meta: numeric }),
  col.accessor('entryQty', { header: 'Entry qty', meta: numeric }),
  col.accessor((r) => r.stopRef.perContractCents, {
    id: 'stopRef',
    header: 'Stop ref (B_entry)',
    meta: numeric,
    cell: (c) => {
      const { proceedsCents, qty } = c.row.original.stopRef;
      return (
        <>
          {formatPerContract(c.getValue())}{' '}
          <span className="text-subtle-foreground">
            ({proceedsCents}/{qty})
          </span>
        </>
      );
    },
  }),
  col.accessor((r) => r.lastMark?.perContractCents ?? null, {
    id: 'lastMark',
    header: 'Last mark',
    meta: numeric,
    cell: (c) => {
      const mark = c.row.original.lastMark;
      if (mark === null) return <span className="text-subtle-foreground">no book</span>;
      return (
        <>
          {formatPerContract(mark.perContractCents)}{' '}
          <span className="text-subtle-foreground">{mark.fresh ? 'fresh' : 'stale'}</span>
        </>
      );
    },
  }),
  col.accessor('exitState', {
    header: 'Exit state',
    cell: (c) => (
      <StatusPill tone={exitTone[c.getValue()]} outline={exitOutlined(c.getValue())}>
        {c.getValue()}
      </StatusPill>
    ),
  }),
  col.accessor('soldQty', { header: 'Sold', meta: numeric }),
];

/** R-DEL-02: held quantity, stop reference and exit state per position. */
export function PositionsTable({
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
    data: snapshot.positions,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });
  return (
    <Card>
      <CardTitle hint="click a row for its full history · ¢ shown for display only">Positions</CardTitle>
      <DataTable
        table={table}
        empty="No open positions."
        paginate
        noun="positions"
        onRowClick={(r) => onSelect({ kind: 'position', ticker: r.ticker })}
        isSelected={(r) => selection?.kind === 'position' && selection.ticker === r.ticker}
        rowLabel={(r) => `position ${r.ticker}`}
      />
    </Card>
  );
}
