import { useLayoutEffect, useState, type ReactNode } from 'react';
import {
  loadLocalUserPreferences,
  resolveThemeMode,
  saveLocalUserPreferences,
  USER_PREFS_STORAGE_KEY,
  watchSystemTheme,
  type ThemePreference,
} from '@/data/localUserPreferences';
import { ThemeSelect } from '@/theme/ThemeSelect';

const pages = [
  { path: '', label: 'エディタへ' },
  { path: 'parts/', label: 'パーツ仕様一覧' },
  { path: 'research/', label: '実機調査一覧' },
  { path: 'help/', label: 'ヘルプ' },
  { path: 'changelog/', label: '更新履歴' },
] as const;

export function ReferenceHeader({ current, children }: {
  current: Exclude<(typeof pages)[number]['path'], ''>;
  children?: ReactNode;
}) {
  const [theme, setTheme] = useState(() => loadLocalUserPreferences().theme);

  useLayoutEffect(() => {
    const restoreTheme = () => setTheme(loadLocalUserPreferences().theme);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === USER_PREFS_STORAGE_KEY || event.key === null) restoreTheme();
    };
    window.addEventListener('pageshow', restoreTheme);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('pageshow', restoreTheme);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => root.classList.toggle('dark', resolveThemeMode(theme) === 'dark');
    apply();
    if (theme === 'system') return watchSystemTheme(apply);
  }, [theme]);

  function changeTheme(next: ThemePreference) {
    saveLocalUserPreferences({
      ...loadLocalUserPreferences(),
      theme: next,
      catalogThemeOverride: true,
    });
    setTheme(next);
  }

  return (
    <header className="catalog-header border-b border-cat-border bg-cat-surface">
      <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto] items-center gap-x-4 px-4 sm:px-6 lg:px-8 xl:flex xl:h-14">
        <span className="flex h-14 items-center font-semibold">Conflux</span>
        <nav aria-label="Conflux" className="col-span-2 row-start-2 flex flex-wrap gap-x-4 pb-2 text-sm xl:pb-0">
          {pages.map(({ path, label }) => path === current ? (
            <span key={path} aria-current="page" className="py-2 font-semibold">{label}</span>
          ) : (
            <a key={path} href={import.meta.env.BASE_URL + path} className="py-2 text-cat-accent underline">{label}</a>
          ))}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 xl:ms-auto">
          {children}
          <ThemeSelect
            value={theme}
            onChange={changeTheme}
            className="h-9 rounded-md border border-cat-border-strong bg-cat-surface px-2 text-sm text-cat-fg"
          />
        </div>
      </div>
    </header>
  );
}
