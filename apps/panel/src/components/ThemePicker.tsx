import { Monitor, Moon, Sun } from 'lucide-react';
import { type ThemeChoice, useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

const options: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

/** Segmented Light / Dark / System picker. UI-only: changes page colours, nothing else. */
export function ThemePicker() {
  const [choice, setChoice] = useTheme();
  return (
    <fieldset
      data-ui-control
      aria-label="Theme"
      className="m-0 inline-flex rounded-[8px] border-0 bg-card-2 p-[3px] shadow-[0_0_0_1px_var(--border)]"
    >
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={choice === value}
          title={`${label} theme`}
          onClick={() => setChoice(value)}
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] text-muted-foreground outline-none transition-colors duration-150',
            'hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
            choice === value && 'bg-card text-foreground shadow-[var(--shadow-border)]',
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          <span>{label}</span>
        </button>
      ))}
    </fieldset>
  );
}
