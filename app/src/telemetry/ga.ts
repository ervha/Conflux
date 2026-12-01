import { normalizeAppBasePath, resolveAppBaseUrl } from '@/routing';
import type { TelemetryPage } from './schema';

const GTAG_SCRIPT_BASE = 'https://www.googletagmanager.com/gtag/js';

export type PublicTelemetryPage = Exclude<TelemetryPage, 'research'>;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

export function isGaTargetPage(page: TelemetryPage): page is PublicTelemetryPage {
  return page !== 'research';
}

export function resolveGaMeasurementId(env: Record<string, unknown> = import.meta.env): string | null {
  const raw = typeof env.VITE_GA_MEASUREMENT_ID === 'string' ? env.VITE_GA_MEASUREMENT_ID.trim() : '';
  return raw || null;
}

export function buildGaPageViewParams(page: PublicTelemetryPage, baseUrl = resolveAppBaseUrl()) {
  const base = normalizeAppBasePath(baseUrl);
  const relative = page === 'editor' ? '' : page === 'invite' ? 'invite' : `${page}/`;
  const pagePath = `${base}${relative}`;
  // 招待リンクのトークンや空間 ID、確認用パラメータを送らないようパスのみで組み立てる。
  const pageLocation = new URL(pagePath, window.location.origin).toString();
  return {
    page_title: document.title,
    page_location: pageLocation,
    page_path: pagePath,
  };
}

function setGaDisabled(measurementId: string, disabled: boolean): void {
  const key: `ga-disable-${string}` = `ga-disable-${measurementId}`;
  if (disabled && window[key] === undefined && typeof window.gtag !== 'function') return;
  window[key] = disabled;
}

function ensureGtagInitialized(measurementId: string): void {
  const src = `${GTAG_SCRIPT_BASE}?id=${encodeURIComponent(measurementId)}`;
  let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
  if (!script) {
    script = document.createElement('script');
    script.async = true;
    script.src = src;
    script.dataset.confluxGa = measurementId;
    (document.head ?? document.documentElement).appendChild(script);
  }
  window.dataLayer ??= [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag() {
      // Google の gtag.js は Array ではなく Arguments オブジェクトを dataLayer に積む前提で動作する。
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
  }
  if (script.dataset.confluxGaConfigured !== '1') {
    script.dataset.confluxGaConfigured = '1';
    window.gtag('js', new Date());
    window.gtag('config', measurementId, { send_page_view: false });
  }
}

export function createGaTracker({
  measurementId,
  canSend,
  baseUrl,
}: {
  measurementId: string | null;
  canSend: () => boolean;
  baseUrl?: string;
}) {
  let disposed = false;
  let lastPublicPage: PublicTelemetryPage | null = null;
  let sentForCurrentPage = false;

  function canActivate(page: PublicTelemetryPage | null): page is PublicTelemetryPage {
    return !disposed && Boolean(measurementId) && page !== null && canSend();
  }

  function sendPageView(page: PublicTelemetryPage): void {
    if (!measurementId) return;
    setGaDisabled(measurementId, false);
    ensureGtagInitialized(measurementId);
    window.gtag?.('event', 'page_view', buildGaPageViewParams(page, baseUrl));
    sentForCurrentPage = true;
  }

  function sync(): void {
    if (disposed || !measurementId) return;
    if (!canActivate(lastPublicPage)) {
      setGaDisabled(measurementId, true);
      return;
    }
    setGaDisabled(measurementId, false);
    if (!sentForCurrentPage) {
      sendPageView(lastPublicPage);
    }
  }

  return {
    trackPageView(page: TelemetryPage): void {
      if (disposed || !isGaTargetPage(page)) return;
      lastPublicPage = page;
      sentForCurrentPage = false;
      if (!canActivate(page)) {
        if (measurementId) setGaDisabled(measurementId, true);
        return;
      }
      sendPageView(page);
    },
    sync,
    dispose(): void {
      disposed = true;
      if (measurementId) setGaDisabled(measurementId, true);
    },
  };
}
