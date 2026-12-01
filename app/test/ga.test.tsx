import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { LocalPreviewBackend } from '@/backend';
import { TELEMETRY_PREFERENCE_KEY } from '@/data/localUserPreferences';
import { ChangelogPage } from '@/guide/ChangelogPage';
import { HelpPage } from '@/guide/HelpPage';
import { SitemapPage } from '@/guide/SitemapPage';
import { PartsCatalogPage } from '@/parts-catalog/PartsCatalogPage';
import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { setTelemetryEnabled, startBrowserTelemetry } from '@/telemetry/browser';
import { TELEMETRY_BUFFER_KEY } from '@/telemetry/core';
import { resolveGaMeasurementId } from '@/telemetry/ga';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';

vi.mock('@/telemetry/release', () => ({
  telemetryReleased: true,
  telemetryHelpHref: '/help/',
}));

const MEASUREMENT_ID = 'G-L44342JCDW';

let originalUrl = '';
let stopTelemetry: (() => void) | null = null;

function readDataLayerCalls(): unknown[][] {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

function readPageViews() {
  return readDataLayerCalls()
    .filter((args) => args[0] === 'event' && args[1] === 'page_view')
    .map((args) => args[2]);
}

function startProductionTelemetry(options?: {
  page?: () => 'editor' | 'invite' | 'parts' | 'help' | 'changelog' | 'research' | 'sitemap';
  isOwnerPreview?: () => boolean;
  isPracticeBoard?: () => boolean;
  url?: string;
}) {
  stopTelemetry?.();
  vi.stubEnv('DEV', false);
  vi.stubEnv('CONFLUX_PREVIEW', undefined);
  vi.stubEnv('VITE_GA_MEASUREMENT_ID', MEASUREMENT_ID);
  window.history.replaceState(null, '', options?.url ?? '/?backend=production');
  const handle = startBrowserTelemetry({
    page: options?.page ?? (() => 'editor'),
    isOwnerPreview: options?.isOwnerPreview,
    isPracticeBoard: options?.isPracticeBoard,
  });
  stopTelemetry = () => handle.dispose();
  return handle;
}

beforeEach(() => {
  originalUrl = window.location.href;
  localStorage.removeItem(TELEMETRY_BUFFER_KEY);
  localStorage.removeItem(TELEMETRY_PREFERENCE_KEY);
});

afterEach(() => {
  stopTelemetry?.();
  stopTelemetry = null;
  useChecklistStore.getState().closeChecklist();
  useSpaceStore.getState().closeSession();
  useSpaceStore.getState().setSpaces([]);
  document.querySelectorAll('script[data-conflux-ga]').forEach((node) => node.remove());
  delete window.gtag;
  delete window.dataLayer;
  delete window[`ga-disable-${MEASUREMENT_ID}`];
  delete (navigator as { webdriver?: boolean }).webdriver;
  localStorage.removeItem(TELEMETRY_BUFFER_KEY);
  localStorage.removeItem(TELEMETRY_PREFERENCE_KEY);
  window.history.replaceState(null, '', originalUrl);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Google Analytics 4 連携', () => {
  it('測定 ID が設定されている場合だけ解決する', () => {
    expect(resolveGaMeasurementId({ VITE_GA_MEASUREMENT_ID: '  G-L44342JCDW  ' })).toBe(MEASUREMENT_ID);
    expect(resolveGaMeasurementId({ VITE_GA_MEASUREMENT_ID: '   ' })).toBeNull();
    expect(resolveGaMeasurementId({})).toBeNull();
  });

  it('公開ページで gtag を動的に読み込み、SPA の招待→エディタ遷移でも秘匿パラメータを除いて計測する', async () => {
    startProductionTelemetry({
      url: '/?backend=production&view=invite&space=sp1&token=secret-token&role=editor',
    });

    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    const app = render(<App backend={backend} />);
    expect(await screen.findByText('スペースへの招待')).toBeInTheDocument();

    const scripts = document.querySelectorAll(`script[src="https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}"]`);
    expect(scripts).toHaveLength(1);
    expect((scripts[0] as HTMLScriptElement).async).toBe(true);

    const callsAfterInvite = readDataLayerCalls();
    expect(callsAfterInvite[0]?.[0]).toBe('js');
    expect(callsAfterInvite[0]?.[1]).toBeInstanceOf(Date);
    expect(callsAfterInvite[1]).toEqual(['config', MEASUREMENT_ID, { send_page_view: false }]);
    expect(readPageViews()).toEqual([
      {
        page_title: document.title,
        page_location: `${window.location.origin}/invite`,
        page_path: '/invite',
      },
    ]);
    expect(JSON.stringify(window.dataLayer)).not.toContain('secret-token');
    expect(JSON.stringify(window.dataLayer)).not.toContain('sp1');

    fireEvent.click(screen.getByRole('button', { name: 'エディタへ戻る' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '新しいスペースを作成' })).toBeInTheDocument());

    expect(document.querySelectorAll('script[data-conflux-ga]')).toHaveLength(1);
    expect(readPageViews()).toEqual([
      {
        page_title: document.title,
        page_location: `${window.location.origin}/invite`,
        page_path: '/invite',
      },
      {
        page_title: document.title,
        page_location: `${window.location.origin}/`,
        page_path: '/',
      },
    ]);

    app.unmount();
    await backend.dispose();
  });

  it('ヘルプ・パーツ仕様一覧・更新履歴・サイトマップの各公開ページを計測する', () => {
    startProductionTelemetry({ page: () => 'help' });
    render(<HelpPage />).unmount();
    render(<PartsCatalogPage />).unmount();
    render(<ChangelogPage entries={[]} />).unmount();
    render(<SitemapPage />).unmount();

    expect(document.querySelectorAll('script[data-conflux-ga]')).toHaveLength(1);
    expect(readPageViews().map((item) => (item as { page_path: string }).page_path)).toEqual([
      '/help/',
      '/parts/',
      '/changelog/',
      '/sitemap/',
    ]);
  });

  it('研究ページ（/research/）では gtag を読み込まず送信もしない', () => {
    startProductionTelemetry({ page: () => 'research', url: '/research/?backend=production' });
    render(<PageTelemetry page="research" />).unmount();

    expect(document.querySelector('script[data-conflux-ga]')).toBeNull();
    expect(window.gtag).toBeUndefined();
    expect(window.dataLayer).toBeUndefined();
  });

  it('初期状態で送信オフのときは gtag を読み込まず、後からオンにすると動的読み込みして計測する', () => {
    setTelemetryEnabled(false);
    startProductionTelemetry({ page: () => 'help' });
    render(<PageTelemetry page="help" />);

    expect(document.querySelector('script[data-conflux-ga]')).toBeNull();
    expect(window.gtag).toBeUndefined();
    expect(window.dataLayer).toBeUndefined();

    setTelemetryEnabled(true);
    expect(document.querySelectorAll('script[data-conflux-ga]')).toHaveLength(1);
    expect(readPageViews()).toEqual([
      {
        page_title: document.title,
        page_location: `${window.location.origin}/help/`,
        page_path: '/help/',
      },
    ]);
  });

  it('計測開始後に設定オフや他タブ変更、オーナープレビューに入ると GA を停止する', () => {
    let ownerPreview = false;
    startProductionTelemetry({
      page: () => 'editor',
      isOwnerPreview: () => ownerPreview,
    });

    const first = render(<PageTelemetry page="editor" />);
    expect(readPageViews()).toHaveLength(1);
    expect(window[`ga-disable-${MEASUREMENT_ID}`]).toBe(false);
    first.unmount();

    setTelemetryEnabled(false);
    expect(window[`ga-disable-${MEASUREMENT_ID}`]).toBe(true);
    render(<PageTelemetry page="parts" />).unmount();
    expect(readPageViews()).toHaveLength(1);

    setTelemetryEnabled(true);
    expect(window[`ga-disable-${MEASUREMENT_ID}`]).toBe(false);
    expect(readPageViews()).toHaveLength(2);

    localStorage.setItem(TELEMETRY_PREFERENCE_KEY, 'off');
    window.dispatchEvent(new StorageEvent('storage', { key: TELEMETRY_PREFERENCE_KEY, storageArea: localStorage }));
    expect(window[`ga-disable-${MEASUREMENT_ID}`]).toBe(true);

    localStorage.setItem(TELEMETRY_PREFERENCE_KEY, 'on');
    window.dispatchEvent(new StorageEvent('storage', { key: TELEMETRY_PREFERENCE_KEY, storageArea: localStorage }));
    expect(window[`ga-disable-${MEASUREMENT_ID}`]).toBe(false);

    ownerPreview = true;
    render(<PageTelemetry page="editor" />).unmount();
    expect(window[`ga-disable-${MEASUREMENT_ID}`]).toBe(true);
    expect(readPageViews()).toHaveLength(2);
  });

  it.each([
    {
      name: '練習盤面',
      setup: () => startProductionTelemetry({ isPracticeBoard: () => true }),
    },
    {
      name: 'CONFLUX_PREVIEW',
      setup: () => {
        startProductionTelemetry();
        vi.stubEnv('CONFLUX_PREVIEW', '1');
      },
    },
    {
      name: 'local-preview モード',
      setup: () => {
        vi.stubEnv('DEV', false);
        vi.stubEnv('CONFLUX_PREVIEW', undefined);
        vi.stubEnv('MODE', 'local-preview');
        vi.stubEnv('VITE_GA_MEASUREMENT_ID', MEASUREMENT_ID);
        window.history.replaceState(null, '', '/?backend=production');
        const handle = startBrowserTelemetry({ page: () => 'editor' });
        stopTelemetry = () => handle.dispose();
      },
    },
    {
      name: 'DEV 環境',
      setup: () => {
        startProductionTelemetry();
        vi.stubEnv('DEV', true);
      },
    },
    {
      name: 'WebDriver',
      setup: () => {
        Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => true });
        startProductionTelemetry();
      },
    },
    {
      name: '非本番バックエンド',
      setup: () => startProductionTelemetry({ url: '/?backend=staging' }),
    },
    {
      name: '測定 ID 未設定',
      setup: () => {
        vi.stubEnv('DEV', false);
        vi.stubEnv('CONFLUX_PREVIEW', undefined);
        vi.stubEnv('VITE_GA_MEASUREMENT_ID', '');
        window.history.replaceState(null, '', '/?backend=production');
        const handle = startBrowserTelemetry({ page: () => 'editor' });
        stopTelemetry = () => handle.dispose();
      },
    },
  ])('$name では gtag を読み込まない', ({ setup }) => {
    setup();
    render(<PageTelemetry page="editor" />).unmount();
    expect(document.querySelector('script[data-conflux-ga]')).toBeNull();
    expect(window.gtag).toBeUndefined();
    expect(window.dataLayer).toBeUndefined();
  });
});
