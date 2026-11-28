import { StrictMode } from 'react';
import { loadLocalUserPreferences, resolveThemeMode } from '@/data/localUserPreferences';
import { createRoot } from 'react-dom/client';
import { PartsCatalogPage } from './PartsCatalogPage';
import './catalog.css';

const theme = loadLocalUserPreferences().theme;
document.documentElement.classList.toggle('dark', resolveThemeMode(theme) === 'dark');

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <PartsCatalogPage />
  </StrictMode>,
);
