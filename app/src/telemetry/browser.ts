import {
  getLocalTelemetryEnabled, saveLocalTelemetryEnabled, subscribeLocalTelemetryEnabled,
} from '@/data/localUserPreferences';
import { resolveFirebaseConfig } from '@/data/firebaseConfig';
import { isCompactLayout } from '@/shell/useCompactLayout';
import { createTelemetry, TELEMETRY_BUFFER_KEY } from './core';
import type { TelemetryDimensions, TelemetryEvent, TelemetryPage } from './schema';

function isPreview() {
  try {
    return !resolveFirebaseConfig(new URLSearchParams(window.location.search).get('backend'));
  } catch {
    return true;
  }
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

type ActiveTelemetry = ReturnType<typeof createTelemetry>;
let activeTelemetry: ActiveTelemetry | null = null;

export function recordTelemetryEvent(event: TelemetryEvent): void {
  activeTelemetry?.recordEvent(event);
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
  const preview = isPreview();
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
  });
  activeTelemetry = telemetry;

  discardPendingTelemetry();
  const unsubscribe = subscribeLocalTelemetryEnabled(discardPendingTelemetry);
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  window.addEventListener('storage', (event) => {
    if (event.key === TELEMETRY_BUFFER_KEY) discardPendingTelemetry();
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
      listeners.abort();
      unsubscribe();
    },
    recordBoundaryError(reason: unknown) {
      telemetry.recordError({ page: page(), area: 'react_boundary', reason });
    },
  };
}

type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
