import type { CSSProperties, ReactNode } from 'react';
import type { Tone } from '@/lib/status';

/** DESIGN.md B §4: white card, 1px status border, icon in status color, title 14/600. */
export function Alert({
  tone,
  icon,
  title,
  children,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  const style = { '--c': `var(--status-${tone})` } as CSSProperties;
  return (
    <div
      role="alert"
      style={style}
      className="flex gap-3 rounded-[6px] border border-[color-mix(in_srgb,var(--c)_40%,var(--pill-base))] bg-card px-3.5 py-3"
    >
      <span aria-hidden className="mt-0.5 text-[var(--c)]">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-[14px]">{title}</p>
        {children !== undefined && <div className="text-[13px] text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}
