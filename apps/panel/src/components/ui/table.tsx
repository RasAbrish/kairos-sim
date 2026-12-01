import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** DESIGN.md B §4: no zebra, 1px row dividers, 12px muted header, 40px rows; wraps in a horizontal scroller. */
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    // `relative` keeps absolutely positioned children (e.g. sr-only labels) inside the scroller, so a wide
    // table can never widen the page on phones.
    <div className="relative w-full overflow-x-auto">
      <table className={cn('w-full border-collapse text-[14px]', className)} {...props} />
    </div>
  );
}

export const TableHeader = (props: ComponentProps<'thead'>) => <thead {...props} />;
export const TableBody = (props: ComponentProps<'tbody'>) => <tbody {...props} />;

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return <tr className={cn('transition-colors duration-150 hover:bg-[var(--hover)]', className)} {...props} />;
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      className={cn('whitespace-nowrap px-2.5 py-2 text-left font-medium text-[12px] text-muted-foreground', className)}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('h-10 whitespace-nowrap border-border border-t px-2.5', className)} {...props} />;
}
