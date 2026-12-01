import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** DESIGN.md B §4: white card, 8px radius, 1px shadow-border (no CSS border), 20px padding. */
export function Card({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-slot="card"
      className={cn('min-w-0 rounded-[8px] bg-card p-5 shadow-[var(--shadow-card)]', className)}
      {...props}
    />
  );
}

/** Section label row with an optional muted hint on the right. */
export function CardTitle({
  children,
  hint,
  className,
}: {
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        'mb-3 flex items-baseline justify-between gap-2 font-medium text-[14px] tracking-[-0.01em]',
        className,
      )}
    >
      <span>{children}</span>
      {hint !== undefined && <small className="font-normal text-[12px] text-subtle-foreground">{hint}</small>}
    </h2>
  );
}
