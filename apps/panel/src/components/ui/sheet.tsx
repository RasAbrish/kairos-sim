import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';

/**
 * shadcn-style side sheet (Radix Dialog): focus-trapped, Esc / overlay / ✕ to close. Display only:
 * it holds no form and nothing in it can write.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  badge,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[var(--overlay)]" />
        <Dialog.Content
          data-ui-control
          className="sheet-in fixed inset-y-0 right-0 z-50 flex w-full max-w-[640px] flex-col bg-card text-foreground shadow-[var(--shadow-popover)] outline-none"
        >
          <div className="flex items-start justify-between gap-3 border-border border-b px-6 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Dialog.Title className="font-semibold text-[17px] tracking-[-0.02em]">{title}</Dialog.Title>
                {badge}
              </div>
              <Dialog.Description className="mt-0.5 text-[12.5px] text-muted-foreground">
                {description}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close details"
                className="cursor-pointer rounded-[6px] p-1.5 text-muted-foreground outline-none hover:bg-[var(--hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
