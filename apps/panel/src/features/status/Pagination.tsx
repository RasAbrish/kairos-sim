import type { Table as TanTable } from '@tanstack/react-table';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Select } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const PAGE_SIZES = [10, 25, 50] as const;

/** Page numbers to show: all when few, else first, last and the current neighbourhood with gaps. */
export function pageItems(current: number, count: number): (number | 'gap-start' | 'gap-end')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const near = [current - 1, current, current + 1].filter((p) => p > 0 && p < count - 1);
  const items: (number | 'gap-start' | 'gap-end')[] = [0];
  if ((near[0] ?? 1) > 1) items.push('gap-start');
  items.push(...near);
  if ((near[near.length - 1] ?? count - 2) < count - 2) items.push('gap-end');
  items.push(count - 1);
  return items;
}

const btn =
  'inline-flex size-8 cursor-pointer items-center justify-center rounded-[6px] text-[12.5px] outline-none transition-colors duration-150 hover:bg-[var(--hover)] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35';

// One icon button (first / previous / next / last).
function NavButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(btn, 'shadow-[var(--shadow-border)]')}
    >
      {children}
    </button>
  );
}

// Rows-per-page picker (shadcn-style Radix Select).
function PageSize({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <Select.Root value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <Select.Trigger
        aria-label="Rows per page"
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] bg-card px-2.5 font-mono text-[12px] text-foreground shadow-[var(--shadow-border)] outline-none hover:bg-[var(--hover)] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Select.Value />
        <Select.Icon>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          className="pop-in z-50 min-w-[var(--radix-select-trigger-width)] rounded-[8px] bg-card text-foreground shadow-[var(--shadow-popover)]"
        >
          <Select.Viewport className="p-1">
            {PAGE_SIZES.map((n) => (
              <Select.Item
                key={n}
                value={String(n)}
                className="relative flex cursor-pointer select-none items-center rounded-[5px] py-1.5 pr-2 pl-7 font-mono text-[12px] outline-none data-[highlighted]:bg-[var(--hover)]"
              >
                <span className="absolute left-2 inline-flex size-3.5 items-center justify-center">
                  <Select.ItemIndicator>
                    <Check className="size-3.5" />
                  </Select.ItemIndicator>
                </span>
                <Select.ItemText>{n}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

/**
 * Always-visible pagination bar (shadcn data-table style): "Showing x–y of n", rows per page, first /
 * previous / page numbers / next / last. A view control only: it changes which rows are shown, nothing else.
 */
export function Pagination<T>({ table, noun = 'rows' }: { table: TanTable<T>; noun?: string }) {
  const { pageIndex, pageSize } = table.getState().pagination;
  const total = table.getPrePaginationRowModel().rows.length;
  const pages = Math.max(1, table.getPageCount());
  const from = total === 0 ? 0 : pageIndex * pageSize + 1;
  const to = Math.min(total, (pageIndex + 1) * pageSize);
  return (
    <nav
      data-ui-control
      aria-label="Pagination"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 border-border border-t pt-3 text-[12.5px] text-muted-foreground"
    >
      <p className="num" aria-live="polite">
        Showing <span className="text-foreground">{from}</span>–<span className="text-foreground">{to}</span> of{' '}
        <span className="text-foreground">{total}</span> {noun}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span>Rows per page</span>
          <PageSize value={pageSize} onChange={(n) => table.setPageSize(n)} />
        </div>
        <div className="flex items-center gap-1">
          <NavButton label="First page" disabled={!table.getCanPreviousPage()} onClick={() => table.firstPage()}>
            <ChevronsLeft className="size-4" />
          </NavButton>
          <NavButton label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
            <ChevronLeft className="size-4" />
          </NavButton>
          {pageItems(pageIndex, pages).map((p) =>
            typeof p === 'string' ? (
              <span key={p} aria-hidden className="w-6 text-center">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                aria-label={`Page ${p + 1}`}
                aria-current={p === pageIndex ? 'page' : undefined}
                onClick={() => table.setPageIndex(p)}
                className={cn(
                  btn,
                  'num',
                  p === pageIndex && 'bg-primary font-semibold text-primary-foreground hover:bg-primary',
                )}
              >
                {p + 1}
              </button>
            ),
          )}
          <NavButton label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
            <ChevronRight className="size-4" />
          </NavButton>
          <NavButton label="Last page" disabled={!table.getCanNextPage()} onClick={() => table.lastPage()}>
            <ChevronsRight className="size-4" />
          </NavButton>
        </div>
      </div>
    </nav>
  );
}
