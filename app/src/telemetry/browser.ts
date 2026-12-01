import {
  getLocalTelemetryEnabled, saveLocalTelemetryEnabled, subscribeLocalTelemetryEnabled, TELEMETRY_PREFERENCE_KEY,
} from '@/data/localUserPreferences';
import { PRODUCTION_FIREBASE_CONFIG, resolveFirebaseConfig } from '@/data/firebaseConfig';
import { isCompactLayout } from '@/shell/useCompactLayout';
import { createTelemetry, TELEMETRY_BUFFER_KEY, type StorageAccess, type TelemetrySink } from './core';
import { flushTelemetry } from './flush';
import { createGaTracker, resolveGaMeasurementId } from './ga';
import { TELEMETRY_DELAY_MS, TELEMETRY_NOTICE_EVENT, TELEMETRY_NOTICE_KEY } from './notice';
import { telemetryReleased } from './release';
import type { TelemetryDimensions, TelemetryEvent, TelemetryPage } from './schema';

function browserTarget() {
  try {
    return resolveFirebaseConfig(new URLSearchParams(window.location.search).get('backend'));
  } catch {
    return null;
  }
}

type ActiveTelemetry = ReturnType<typeof createTelemetry>;
type ActiveGaTracker = ReturnType<typeof createGaTracker>;
let activeTelemetry: ActiveTelemetry | null = null;
let activeGaTracker: ActiveGaTracker | null = null;

export function recordTelemetryEvent(event: TelemetryEvent): void {
  activeTelemetry?.recordEvent(event);
}

export function recordGaPageView(page: TelemetryPage): void {
  activeGaTracker?.trackPageView(page);
}

export function isProductionTelemetryPage() {
  return !import.meta.env.CONFLUX_PREVIEW && !import.meta.env.DEV && !navigator.webdriver
    && browserTarget()?.config.projectId === PRODUCTION_FIREBASE_CONFIG.projectId;
}

function findLoadedChunk(source: string): string | undefined {
  if (!source || !URL.canParse(source, window.location.href)
    || typeof PerformanceResourceTiming === 'undefined') return;
  const url = new URL(source, window.location.href);
  const assets = new URL(import.meta.env.BASE_URL + 'assets/', window.location.origin);
  if (url.origin !== assets.origin || url.search || url.hash || !url.pathname.startsWith(assets.pathname)) return;
  // 発生元はブラウザが読み込んだスクリプトに限定する。
  if (!performance.getEntriesByName(url.href, 'resource').some((entry) =>
    entry instanceof PerformanceResourceTiming
    && (entry.initiatorType === 'script' || entry.initiatorType === 'link'),
  )) return;
  return url.pathname.slice(assets.pathname.length);
}

export function setTelemetryEnabled(enabled: boolean): void {
  saveLocalTelemetryEnabled(enabled);
  if (!enabled) discardPendingTelemetry();
}

function discardPendingTelemetry() {
  try {
    if (!getLocalTelemetryEnabled()) window.localStorage.removeItem(TELEMETRY_BUFFER_KEY);
  } catch {
    // ストレージを利用できない環境では計測も停止する。
  }
}

export function startBrowserTelemetry({
  page, authBucket = () => 'guest', isOwnerPreview = () => false, isPracticeBoard = () => false,
}: {
  page: () => TelemetryPage;
  authBucket?: () => TelemetryDimensions['authBucket'];
  isOwnerPreview?: () => boolean;
  isPracticeBoard?: () => boolean;
}) {
  const storage: StorageAccess = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
  const preview = !browserTarget() || import.meta.env.MODE === 'local-preview';
  const canRun = telemetryReleased && isProductionTelemetryPage();
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let sink: TelemetrySink | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let flushRequested = false;
  let optOutRevision = 0;
  let lastRecordAt = 0;

  function schedule(delay: number) {
    if (!canRun || listeners.signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delay);
  }

  async function flush() {
    if (!canRun) return;
    if (pending) {
      flushRequested = true;
      return;
    }
    try {
      const notice = storage.getItem(TELEMETRY_NOTICE_KEY);
      if (notice === null) return;
      const shownAt = notice === 'closed' ? 0 : Number(notice);
      if (!Number.isSafeInteger(shownAt) || shownAt < 0) return;
      const wait = shownAt + TELEMETRY_DELAY_MS - Date.now();
      if (wait > 0) {
        schedule(Math.max(wait, lastRecordAt + TELEMETRY_DELAY_MS - Date.now()));
        return;
      }
      const revision = optOutRevision;
      const canAcknowledge = () => revision === optOutRevision && getLocalTelemetryEnabled();
      const canSend = () => canAcknowledge() && !listeners.signal.aborted && !isOwnerPreview() && !isPracticeBoard();
      if (!canSend()) return;

      pending = true;
      const run = () => flushTelemetry({
        storage, canSend, canAcknowledge,
        send: async (payload, check) => {
          const { createFirestoreTransport } = await import('./firestoreTransport');
          if (!canSend()) return false;
          sink ??= createFirestoreTransport({ config: PRODUCTION_FIREBASE_CONFIG, targetLabel: 'telemetry' });
          return sink.send(payload, check);
        },
      });
      if (navigator.locks) await navigator.locks.request(TELEMETRY_BUFFER_KEY, run);
      else await run();
    } catch {
      // 送信やストレージのエラーは画面の動作に影響させない。
    } finally {
      pending = false;
      if (flushRequested) {
        flushRequested = false;
        schedule(0);
      }
    }
  }

  const telemetry = createTelemetry({
    storage,
    now: () => new Date(),
    isEnabled: getLocalTelemetryEnabled,
    environment: () => ({
      preview,
      ownerPreview: isOwnerPreview(),
      practiceBoard: isPracticeBoard(),
      dev: import.meta.env.DEV,
      webdriver: window.navigator.webdriver === true,
    }),
    dimensions: () => ({ viewport: isCompactLayout() ? 'compact' : 'regular', authBucket: authBucket() }),
    findChunk: findLoadedChunk,
    onRecord() {
      lastRecordAt = Date.now();
      schedule(TELEMETRY_DELAY_MS);
    },
  });

  activeTelemetry = telemetry;
  const ga = createGaTracker({
    measurementId: resolveGaMeasurementId(),
    canSend: () => (
      !listeners.signal.aborted
      && telemetryReleased
      && isProductionTelemetryPage()
      && !preview
      && !isOwnerPreview()
      && !isPracticeBoard()
      && getLocalTelemetryEnabled()
    ),
  });
  activeGaTracker = ga;

  discardPendingTelemetry();
  const unsubscribe = subscribeLocalTelemetryEnabled(() => {
    if (!getLocalTelemetryEnabled()) optOutRevision += 1;
    discardPendingTelemetry();
    ga.sync();
  });
  if (canRun) {
    window.addEventListener(TELEMETRY_NOTICE_EVENT, () => schedule(0), options);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flush();
    }, options);
    schedule(0);
  }
  window.addEventListener('storage', (event) => {
    if (event.key === TELEMETRY_PREFERENCE_KEY && event.newValue === 'off') optOutRevision += 1;
    if (event.key === TELEMETRY_PREFERENCE_KEY || event.key === null) ga.sync();
    if (event.key === TELEMETRY_BUFFER_KEY) discardPendingTelemetry();
    if (event.key === TELEMETRY_NOTICE_KEY) schedule(0);
  }, options);
  window.addEventListener('error', (event) => {
    telemetry.recordError({
      page: page(), area: 'window_error', reason: event.error,
      source: { url: event.filename, line: event.lineno, column: event.colno },
    });
  }, options);
  window.addEventListener('unhandledrejection', (event) => {
    telemetry.recordError({ page: page(), area: 'unhandled_rejection', reason: event.reason });
  }, options);

  return {
    dispose() {
      if (activeTelemetry === telemetry) activeTelemetry = null;
      if (activeGaTracker === ga) activeGaTracker = null;
      ga.dispose();
      listeners.abort();
      clearTimeout(timer);
      unsubscribe();
    },
    recordBoundaryError(reason: unknown) {
      telemetry.recordError({ page: page(), area: 'react_boundary', reason });
    },
  };
}
