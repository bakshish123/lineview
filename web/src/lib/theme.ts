import type { MachineState } from '../data/types';
import { Signal } from './emitter';

export type Theme = 'light' | 'dark';

export interface Palette {
  ink: string;
  muted: string;
  rule: string;
  surface: string;
  state: Record<MachineState, string>;
}

const KEY = 'lineview-theme';

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Storage can be blocked; fall through to the system setting.
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Canvas can't use CSS variables, so the current values are read once per theme change. */
function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim() || '#808080';
  return {
    ink: v('--ink'),
    muted: v('--muted'),
    rule: v('--rule'),
    surface: v('--surface'),
    state: { running: v('--running'), setup: v('--setup'), stopped: v('--stopped'), fault: v('--fault') },
  };
}

export const theme = new Signal<Theme>(initial());
document.documentElement.dataset.theme = theme.get();
export const palette = new Signal<Palette>(readPalette());

export function refreshPalette(): void {
  palette.set(readPalette());
}

export function setTheme(next: Theme): void {
  document.documentElement.dataset.theme = next;
  theme.set(next);
  refreshPalette();
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The choice still applies to this visit.
  }
}
