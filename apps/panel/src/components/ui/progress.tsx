import { Progress as ProgressPrimitive } from 'radix-ui';
import { percent } from '@/lib/format';
import { cn } from '@/lib/utils';

/** DESIGN.md B §4: 6px track #ebebeb, black fill; warn ≥ 80 %, danger at 100 %. */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = percent(value, max);
  const fill = pct >= 100 ? 'bg-[var(--status-danger)]' : pct >= 80 ? 'bg-[var(--status-warn)]' : 'bg-primary';
  return (
    <ProgressPrimitive.Root
      value={Math.min(value, max)}
      max={max}
      aria-label={label}
      className="relative mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-border"
    >
      <ProgressPrimitive.Indicator className={cn('h-full rounded-full', fill)} style={{ width: `${pct}%` }} />
    </ProgressPrimitive.Root>
  );
}
