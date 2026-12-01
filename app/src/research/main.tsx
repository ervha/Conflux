import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ResearchPage } from './ResearchPage';
import { signOut } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { observeAuth, signInAnonymous, signInWithGooglePopup } from '@/data/auth';
import { createFirebaseClients } from '@/data/firebase';
import { resolveFirebaseConfig } from '@/data/firebaseConfig';
import { createResearchStore, type ResearchStore } from './researchStore';
import { buildResearchItems } from './researchItems';
import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { startBrowserTelemetry } from '@/telemetry/browser';
import { TelemetryBoundary } from '@/telemetry/TelemetryBoundary';
import '@/theme/reference.css';

let authBucket: 'guest' | 'signed_in' = 'guest';
const telemetry = startBrowserTelemetry({ page: () => 'research', authBucket: () => authBucket });

const files = import.meta.glob<unknown>([
  '../../research/roster.json',
  '../../research/results.json',
], { eager: true, import: 'default' });

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

const items = buildResearchItems(
  files['../../research/roster.json'] ?? [],
  files['../../research/results.json'],
);
const view = createRoot(root);
const target = resolveFirebaseConfig(new URLSearchParams(window.location.search).get('backend'));
function render(store?: ResearchStore, connectionError = false, accountControls?: ReactNode) {
  authBucket = store ? 'signed_in' : 'guest';
  view.render(
    <StrictMode>
      <TelemetryBoundary onError={telemetry.recordBoundaryError}>
        <PageTelemetry page="research" />
        <ResearchPage key={store ? `${store.isAdmin ? 'admin' : 'anonymous'}:${store.uid}` : 'offline'}
          items={items} store={store} connectionError={connectionError} accountControls={accountControls} />
      </TelemetryBoundary>
    </StrictMode>,
  );
}

render();
if (target) {
  const clients = createFirebaseClients(target.config, { name: 'research', emulator: target.emulator });
  const adminClients = createFirebaseClients(target.config, {
    name: 'research-admin', emulator: target.emulator, cache: 'memory',
  });

  // 管理者認証と分けて、通常利用に戻ったときも担当者の匿名 UID を再利用する。
  let anonymousStore: Promise<ResearchStore> | undefined;
  async function connectAnonymous() {
    await clients.auth.authStateReady();
    const current = clients.auth.currentUser;
    if (current?.isAnonymous) return createResearchStore(clients.db, current.uid);
    const actor = await signInAnonymous(clients.auth);
    if (actor.kind !== 'anonymous') throw new Error('匿名認証に失敗しました。');
    return createResearchStore(clients.db, actor.uid);
  }

  let store: ResearchStore | undefined;
  let connectionError = false;
  let pending = false;
  let accountError = '';

  function renderAccount() {
    render(store, connectionError, (
      <div className="text-sm">
        {store?.isAdmin && <p>管理者モード</p>}
        <Button type="button" variant="ghost" disabled={pending} onClick={() => void switchAccount()}>
          {store?.isAdmin ? '管理者からサインアウト' : '管理者として Google でサインイン'}
        </Button>
        {accountError && <p role="alert">{accountError}</p>}
      </div>
    ));
  }

  async function switchAccount() {
    if (pending) return;
    pending = true;
    accountError = '';
    const signingOut = store?.isAdmin === true;
    renderAccount();
    try {
      if (signingOut) {
        await signOut(adminClients.auth);
      } else {
        const state = await signInWithGooglePopup(adminClients.auth);
        if (state.kind === 'guest' || !state.isAdmin) {
          await signOut(adminClients.auth);
          accountError = 'この Google アカウントには管理者権限がありません。';
        }
      }
    } catch {
      accountError = signingOut ? 'サインアウトできませんでした。' : 'Google でサインインできませんでした。';
    } finally {
      pending = false;
      renderAccount();
    }
  }

  let revision = 0;
  observeAuth(adminClients.auth, async (state) => {
    const currentRevision = ++revision;
    if (state.kind !== 'guest' && state.isAdmin) {
      if (!store?.isAdmin || store.uid !== state.uid) {
        store = createResearchStore(adminClients.db, state.uid, true);
      }
      connectionError = false;
      renderAccount();
      return;
    }

    if (store?.isAdmin) {
      store = undefined;
      renderAccount();
    }
    anonymousStore ??= connectAnonymous();
    try {
      const next = await anonymousStore;
      if (currentRevision !== revision) return;
      store = next;
      connectionError = false;
    } catch {
      if (currentRevision !== revision) return;
      anonymousStore = undefined;
      connectionError = true;
    }
    renderAccount();
  });
}
