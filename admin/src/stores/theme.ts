import { create } from 'zustand';

export type Theme = 'light' | 'dark';
/** What the user asked for. 'system' tracks the OS. */
export type ThemePref = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'lightman.theme';
/** The pre-port store wrote a resolved light|dark here. Migrated on first read. */
const LEGACY_KEY = 'lightman_theme';

function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getInitialPref(): ThemePref {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;

  // Read the legacy key rather than resetting everyone to the default. Not
  // deleted, so reverting this commit still finds the user's choice.
  const legacy = localStorage.getItem(LEGACY_KEY);
  if (legacy === 'light' || legacy === 'dark') return legacy;

  return 'system';
}

export function resolveTheme(pref: ThemePref): Theme {
  return pref === 'system' ? systemTheme() : pref;
}

/**
 * [data-theme] on <html> is the single source of truth — lightman.css's
 * [data-theme='dark'] block, the compat file's dark form fixes, and the
 * @custom-variant rebind in index.css all key off it.
 *
 * The .dark class is still mirrored for the one surviving `dark:` utility
 * (DashboardPage.tsx) and any straggler. It goes away once that is converted.
 */
function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

/** Apply the stored theme before first paint. Called from main.tsx. */
export function initTheme(): void {
  const pref = getInitialPref();
  apply(resolveTheme(pref));

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    // Only follow the OS while the user has explicitly chosen to.
    if (useThemeStore.getState().pref === 'system') {
      const next = systemTheme();
      apply(next);
      useThemeStore.setState({ theme: next });
    }
  });
}

interface ThemeStore {
  /** The resolved theme actually on screen. */
  theme: Theme;
  /** What the user picked — 'system' means "follow the OS". */
  pref: ThemePref;
  setPref: (pref: ThemePref) => void;
  /** Topbar sun/moon button: a straight light <-> dark flip. */
  toggleTheme: () => void;
}

const initialPref = getInitialPref();

export const useThemeStore = create<ThemeStore>((set, get) => ({
  theme: resolveTheme(initialPref),
  pref: initialPref,

  setPref: (pref) => {
    localStorage.setItem(STORAGE_KEY, pref);
    const theme = resolveTheme(pref);
    apply(theme);
    set({ pref, theme });
  },

  toggleTheme: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
    get().setPref(next);
  },
}));
