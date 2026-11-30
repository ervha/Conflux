import { useLayoutEffect, useState } from 'react';
import {
  loadLocalUserPreferences,
  resolveThemeMode,
  saveLocalUserPreferences,
  USER_PREFS_STORAGE_KEY,
  watchSystemTheme,
  type ThemePreference,
} from '@/data/localUserPreferences';

import { resolveFirebaseConfig } from '@/data/firebaseConfig';
import type { SendReport } from '@/reports/reportDraft';
import type { SitePage } from '@/sitePages';
import { SiteHeader } from './SiteHeader';

export function ReferencePageHeader({ current, sendReport }: {
  current: Exclude<SitePage, ''>;
  sendReport?: SendReport;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [defaultSender] = useState((): SendReport | undefined => {
    const target = resolveFirebaseConfig(new URLSearchParams(window.location.search).get('backend'));
    if (!target) return undefined;
    return async (draft) => {
      const { createReportSender } = await import('@/reports/reportStore');
      await createReportSender(target)(draft);
    };
  });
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
    <SiteHeader
      current={current}
      sendReport={sendReport ?? defaultSender}
      settings={{
        open: settingsOpen,
        onOpenChange: setSettingsOpen,
        themePreference: theme,
        onChangeThemePreference: changeTheme,
      }}
    />
  );
}
