import { Check, ChevronDown } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

const ALL = '__all__'; // Radix Select forbids '' as an item value

/**
 * shadcn-style select (Radix Select) used for the audit filters. `value === ''` means "all".
 * A view filter only: it narrows the rows shown and changes nothing else.
 */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn('grid min-w-0 gap-1 text-[12px] text-muted-foreground', className)}>
      <span>{label}</span>
      <SelectPrimitive.Root value={value === '' ? ALL : value} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
        <SelectPrimitive.Trigger
          aria-label={`Filter by ${label}`}
          className={cn(
            'inline-flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] bg-card px-2.5 text-left text-[13px] text-foreground',
            'shadow-[var(--shadow-border)] outline-none transition-colors duration-150 hover:bg-[var(--hover)]',
            'focus-visible:ring-2 focus-visible:ring-ring data-[placeholder]:text-muted-foreground',
          )}
        >
          <span className="truncate font-mono text-[12px]">
            <SelectPrimitive.Value />
          </span>
          <SelectPrimitive.Icon>
            <ChevronDown className="size-3.5 text-muted-foreground" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={4}
            className="pop-in z-50 max-h-[min(360px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[8px] bg-card text-foreground shadow-[var(--shadow-popover)]"
          >
            <SelectPrimitive.Viewport className="p-1">
              {[ALL, ...options].map((o) => (
                <SelectPrimitive.Item
                  key={o}
                  value={o}
                  className={cn(
                    'relative flex cursor-pointer select-none items-center rounded-[5px] py-1.5 pr-2 pl-7 font-mono text-[12px] outline-none',
                    'data-[highlighted]:bg-[var(--hover)] data-[state=checked]:font-semibold',
                  )}
                >
                  <span className="absolute left-2 inline-flex size-3.5 items-center justify-center">
                    <SelectPrimitive.ItemIndicator>
                      <Check className="size-3.5" />
                    </SelectPrimitive.ItemIndicator>
                  </span>
                  <SelectPrimitive.ItemText>{o === ALL ? 'All' : o}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </div>
  );
}
