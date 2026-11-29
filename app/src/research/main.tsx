import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLocalUserPreferences, resolveThemeMode, watchSystemTheme } from '@/data/localUserPreferences';
import { ResearchPage } from './ResearchPage';
import { buildResearchItems } from './researchItems';
import '../parts-catalog/catalog.css';

const files = import.meta.glob<unknown>([
  '../../research/roster.json',
  '../../research/results.json',
], { eager: true, import: 'default' });

function applyTheme() {
  const { theme } = loadLocalUserPreferences();
  document.documentElement.classList.toggle('dark', resolveThemeMode(theme) === 'dark');
}

applyTheme();
const unwatchTheme = watchSystemTheme(applyTheme);
window.addEventListener('storage', applyTheme);
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    unwatchTheme();
    window.removeEventListener('storage', applyTheme);
  });
}

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

const items = buildResearchItems(
  files['../../research/roster.json'] ?? [],
  files['../../research/results.json'],
);
createRoot(root).render(
  <StrictMode>
    <ResearchPage items={items} />
  </StrictMode>,
);
