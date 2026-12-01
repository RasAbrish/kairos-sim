import { flexRender, type Table as TanTable } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, PanelRightOpen } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/**
 * Renders a TanStack table with shadcn table styling. The only interactive elements are UI-only:
 * column sort toggles, pagination and "open details" (marked `data-ui-control`); nothing here can
 * change engine state.
 */
export function DataTable<T>({
  table,
  empty,
  paginate = false,
  onRowClick,
  isSelected,
  rowLabel,
}: {
  table: TanTable<T>;
  empty: string;
  paginate?: boolean;
  /** Opens the read-only detail sheet for a row. */
  onRowClick?: (row: T) => void;
  isSelected?: (row: T) => boolean;
  rowLabel?: (row: T) => string;
}) {
  const rows = table.getRowModel().rows;
  const clickable = onRowClick !== undefined;
  const columns = table.getVisibleLeafColumns().length + (clickable ? 1 : 0);
  return (
    <div>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((h) => {
                const sorted = h.column.getIsSorted();
                const numeric = (h.column.columnDef.meta as { numeric?: boolean } | undefined)?.numeric === true;
                return (
                  <TableHead
                    key={h.id}
                    className={cn(numeric && 'text-right')}
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                  >
                    {h.column.getCanSort() ? (
                      <span data-ui-control>
                        <button
                          type="button"
                          onClick={h.column.getToggleSortingHandler()}
                          className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                        >
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sorted === 'asc' && <ArrowUp className="size-3" />}
                          {sorted === 'desc' && <ArrowDown className="size-3" />}
                        </button>
                      </span>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </TableHead>
                );
              })}
              {clickable && (
                <TableHead className="w-8">
                  <span className="sr-only">Details</span>
                </TableHead>
              )}
            </tr>
          ))}
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns} className="text-subtle-foreground">
                {empty}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow
                key={row.id}
                data-selected={isSelected?.(row.original) === true || undefined}
                onClick={clickable ? () => onRowClick(row.original) : undefined}
                className={cn(clickable && 'group cursor-pointer', 'data-[selected]:bg-[var(--selected)]')}
              >
                {row.getVisibleCells().map((cell) => {
                  const numeric = (cell.column.columnDef.meta as { numeric?: boolean } | undefined)?.numeric === true;
                  return (
                    <TableCell key={cell.id} className={cn(numeric && 'num text-right')}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  );
                })}
                {clickable && (
                  <TableCell className="w-8 pr-1 text-right">
                    <span data-ui-control>
                      <button
                        type="button"
                        aria-label={`Open details: ${rowLabel?.(row.original) ?? row.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRowClick(row.original);
                        }}
                        className="inline-flex cursor-pointer rounded-[6px] p-1 text-subtle-foreground opacity-60 outline-none group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <PanelRightOpen className="size-4" />
                      </button>
                    </span>
                  </TableCell>
                )}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      {paginate && table.getPageCount() > 1 && (
        <div data-ui-control className="mt-3 flex items-center justify-end gap-2 text-[12px] text-muted-foreground">
          <span className="num">
            page {table.getState().pagination.pageIndex + 1} / {table.getPageCount()}
          </span>
          <button
            type="button"
            aria-label="Previous page"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
            className="rounded-[6px] p-1 shadow-[var(--shadow-border)] disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Next page"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
            className="rounded-[6px] p-1 shadow-[var(--shadow-border)] disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
