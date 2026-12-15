/**
 * Light, dark or system theme. The choice is kept in this browser; "system" follows the
 * device's setting and changes with it. index.html applies the saved theme before the app
 * loads, so a dark page doesn't flash white first.
 */
import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';
export const THEME_KEY = 'broker-crm-theme';

const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export function savedTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && prefersDark());
  document.documentElement.classList.toggle('dark', dark);
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(savedTheme);

  useEffect(() => {
    apply(choice);
    try {
      if (choice === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, choice);
    } catch {
      // Storage can be unavailable (e.g. private mode); the theme still applies for this visit.
    }
    if (choice !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => apply('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [choice]);

  return [choice, setChoice] as const;
}
