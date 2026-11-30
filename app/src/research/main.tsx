import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLocalUserPreferences, resolveThemeMode, watchSystemTheme } from '@/data/localUserPreferences';
import { createReportSender } from '@/reports/reportStore';
import { ResearchPage } from './ResearchPage';
import { signInAnonymous } from '@/data/auth';
import { createFirebaseClients } from '@/data/firebase';
import { resolveFirebaseConfig } from '@/data/firebaseConfig';
import { createResearchStore, type ResearchStore } from './researchStore';
import { buildResearchItems } from './researchItems';
import './research.css';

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
const view = createRoot(root);
const target = resolveFirebaseConfig(new URLSearchParams(window.location.search).get('backend'));
const sendReport = target ? createReportSender(target) : undefined;
function render(store?: ResearchStore, connectionError = false) {
  view.render(
    <StrictMode>
      <ResearchPage items={items} store={store} connectionError={connectionError} sendReport={sendReport} />
    </StrictMode>,
  );
}

render();
if (target) {
  const clients = createFirebaseClients(target.config, { name: 'research', emulator: target.emulator });
  async function connect() {
    try {
      await clients.auth.authStateReady();
      const current = clients.auth.currentUser;
      const actor = current?.isAnonymous
        ? { kind: 'anonymous', uid: current.uid }
        : await signInAnonymous(clients.auth);
      if (actor.kind !== 'anonymous') throw new Error('匿名認証に失敗しました。');
      render(createResearchStore(clients.db, actor.uid));
    } catch {
      render(undefined, true);
    }
  }
  void connect();
}
