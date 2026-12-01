import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** DESIGN.md B §4: segmented control: card-2 track, active segment white with shadow-border. */
export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn('inline-flex rounded-[8px] bg-card-2 p-[3px] shadow-[0_0_0_1px_var(--border)]', className)}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'cursor-pointer rounded-[6px] px-3 py-1.5 text-[13px] text-muted-foreground outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring',
        'data-[state=active]:bg-white data-[state=active]:text-foreground',
        'data-[state=active]:shadow-[0_0_0_1px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.06)]',
        className,
      )}
      {...props}
    />
  );
}

export const TabsContent = (props: ComponentProps<typeof TabsPrimitive.Content>) => (
  <TabsPrimitive.Content className="mt-3 outline-none" {...props} />
);
