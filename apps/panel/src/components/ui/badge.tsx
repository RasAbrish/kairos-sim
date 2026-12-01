import type { CSSProperties, ReactNode } from 'react';
import type { Tone } from '@/lib/status';
import { cn } from '@/lib/utils';

/**
 * Status pill (DESIGN.md B): mono 12px uppercase, tinted background
 * `color-mix(status 9%, card)`, status-colored text; `outline` for unresolved states.
 */
export function StatusPill({
  tone,
  children,
  outline = false,
  dot = false,
  className,
}: {
  tone: Tone;
  children: ReactNode;
  outline?: boolean;
  dot?: boolean;
  className?: string;
}) {
  const style = { '--c': `var(--status-${tone})` } as CSSProperties;
  return (
    <span
      style={style}
      className={cn(
        'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-mono font-semibold text-[12px] uppercase tracking-[0.02em]',
        'bg-[color-mix(in_srgb,var(--c)_var(--pill-mix),var(--pill-base))] text-[var(--c)]',
        outline && 'bg-card ring-1 ring-[color-mix(in_srgb,var(--c)_45%,var(--pill-base))]',
        className,
      )}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-[var(--c)]" />}
      {children}
    </span>
  );
}

/** Reason / info code chip (mono 12px). */
export function CodeChip({ children }: { children: ReactNode }) {
  return (
    <code className="whitespace-nowrap rounded-[5px] bg-card px-1.5 py-0.5 font-medium font-mono text-[12px] shadow-[var(--shadow-border)]">
      {children}
    </code>
  );
}
