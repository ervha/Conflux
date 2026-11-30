import {
  DEFAULT_USER_PREFERENCES,
  SYSTEM_DARK_QUERY,
  USER_PREFS_STORAGE_KEY,
} from '../data/localUserPreferences.ts';

// This function runs as a classic inline script before the page modules load.
// Keep all browser-side dependencies inside the function or pass them as arguments.
function applyInitialTheme({ storageKey, fallback, systemQuery, editor }: {
  storageKey: string;
  fallback: string;
  systemQuery: string;
  editor: boolean;
}) {
  let storedTheme: unknown;
  try {
    storedTheme = JSON.parse(localStorage.getItem(storageKey) ?? 'null')?.theme;
  } catch {
    // Missing or unavailable preferences use the same default as the app.
  }

  const isTheme = (value: unknown) => value === 'light' || value === 'dark' || value === 'system';
  const override = editor ? new URLSearchParams(location.search).get('theme') : null;
  const theme = isTheme(override) ? override : isTheme(storedTheme) ? storedTheme : fallback;
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia?.(systemQuery).matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function initialThemeScript(editor: boolean) {
  const options = {
    editor,
    storageKey: USER_PREFS_STORAGE_KEY,
    fallback: DEFAULT_USER_PREFERENCES.theme,
    systemQuery: SYSTEM_DARK_QUERY,
  };
  return `(${applyInitialTheme.toString()})(${JSON.stringify(options)});`;
}
