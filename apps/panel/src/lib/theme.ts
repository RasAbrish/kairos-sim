import { useEffect, useState } from 'react';

/*
 * Theme preference (10-ui-panel-spec: "theme toggle" is an allowed UI-only control). It only changes
 * how this page looks; it is kept in localStorage and never touches the snapshot or the engine.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';

const KEY = 'kairos-panel-theme';
const QUERY = '(prefers-color-scheme: dark)';
const isChoice = (v: unknown): v is ThemeChoice => v === 'light' || v === 'dark' || v === 'system';

export function readThemeChoice(): ThemeChoice {
  try {
    const v = window.localStorage.getItem(KEY);
    return isChoice(v) ? v : 'system';
  } catch {
    return 'system'; // storage disabled: fall back to the OS preference
  }
}

const systemPrefersDark = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;

export const resolveTheme = (choice: ThemeChoice): 'light' | 'dark' =>
  choice === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : choice;

/** Sets `data-theme` on <html>; CSS tokens in index.css switch on it. */
export function applyTheme(choice: ThemeChoice): void {
  const resolved = resolveTheme(choice);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function useTheme(): readonly [ThemeChoice, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);
  useEffect(() => {
    applyTheme(choice);
    try {
      window.localStorage.setItem(KEY, choice);
    } catch {
      // storage disabled: the choice still applies for this visit
    }
    if (choice !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(QUERY);
    const follow = () => applyTheme('system');
    mq.addEventListener('change', follow);
    return () => mq.removeEventListener('change', follow);
  }, [choice]);
  return [choice, setChoice] as const;
}
