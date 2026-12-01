import type { AuditEntry, Snapshot } from '@kairos/contracts';
import {
  type ColumnFiltersState,
  createColumnHelper,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { CodeChip } from '@/components/ui/badge';
import { formatUtcMillis } from '@/lib/format';
import { DataTable } from './DataTable';

const ac = createColumnHelper<AuditEntry>();
const detailText = (a: AuditEntry): string =>
  Object.entries(a.detail)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
const exact = (row: { getValue: (id: string) => unknown }, id: string, value: unknown) =>
  value === '' || row.getValue(id) === value;

const columns = [
  ac.accessor('seq', { header: '#', meta: { numeric: true } }),
  ac.accessor('atMs', { header: 'Time (UTC)', meta: { numeric: true }, cell: (c) => formatUtcMillis(c.getValue()) }),
  ac.accessor((a) => a.ticker ?? '-', { id: 'ticker', header: 'Ticker', filterFn: exact }),
  ac.accessor('kind', { header: 'Kind', filterFn: exact }),
  ac.accessor('code', { header: 'Code', filterFn: exact, cell: (c) => <CodeChip>{c.getValue()}</CodeChip> }),
  ac.accessor(detailText, {
    id: 'detail',
    header: 'Detail',
    enableSorting: false,
    cell: (c) => <span className="num text-[12px] text-muted-foreground">{c.getValue()}</span>,
  }),
];

const uniq = (values: string[]) => [...new Set(values)].sort();
const inputClass =
  'h-8 min-w-0 rounded-[6px] bg-card px-2 text-[13px] shadow-[var(--shadow-border)] outline-none focus:ring-2 focus:ring-ring';

/** Full audit trace: filter by kind / code / ticker, free-text search, sortable, 25 per page. */
export function AuditTable({ snapshot }: { snapshot: Snapshot }) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'seq', desc: false }]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const options = useMemo(
    () => ({
      kind: uniq(snapshot.audit.map((a) => a.kind)),
      code: uniq(snapshot.audit.map((a) => a.code)),
      ticker: uniq(snapshot.audit.map((a) => a.ticker ?? '-')),
    }),
    [snapshot.audit],
  );
  const table = useReactTable({
    data: snapshot.audit,
    columns,
    state: { sorting, columnFilters, globalFilter },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    globalFilterFn: 'includesString',
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 25 } },
  });
  const filter = (id: 'kind' | 'code' | 'ticker') => (
    <label className="grid gap-1 text-[12px] text-muted-foreground">
      {id}
      <select
        className={inputClass}
        value={(table.getColumn(id)?.getFilterValue() as string | undefined) ?? ''}
        onChange={(e) => table.getColumn(id)?.setFilterValue(e.target.value)}
      >
        <option value="">all</option>
        {options[id].map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div>
      <div data-ui-control className="mb-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        {filter('kind')}
        {filter('code')}
        {filter('ticker')}
        <label className="col-span-2 grid gap-1 text-[12px] text-muted-foreground sm:min-w-56 sm:flex-1">
          search
          <input
            className={inputClass}
            placeholder="e.g. ord-000003"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
          />
        </label>
        <span className="num self-center text-[12px] text-subtle-foreground">
          {table.getFilteredRowModel().rows.length} / {snapshot.audit.length} entries
        </span>
      </div>
      <DataTable table={table} empty="No audit entries match the filters." paginate />
    </div>
  );
}
