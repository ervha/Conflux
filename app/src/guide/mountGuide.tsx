import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLocalUserPreferences, resolveThemeMode } from '@/data/localUserPreferences';
import '@/parts-catalog/catalog.css';

export function mountGuide(page: ReactNode) {
  const { theme } = loadLocalUserPreferences();
  document.documentElement.classList.toggle('dark', resolveThemeMode(theme) === 'dark');
  const root = document.getElementById('root');
  if (!root) throw new Error('#root が見つかりません');
  createRoot(root).render(page);
}
