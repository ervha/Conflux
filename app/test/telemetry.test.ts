import { afterEach, describe, expect, it, vi } from 'vitest';
import { TELEMETRY_PREFERENCE_KEY } from '@/data/localUserPreferences';
import { setTelemetryEnabled, startBrowserTelemetry, recordGaPageView } from '@/telemetry/browser';
import { createTelemetry, TELEMETRY_BUFFER_KEY, type TelemetryEnvironment } from '@/telemetry/core';
import { flushTelemetry } from '@/telemetry/flush';

const normalEnvironment: TelemetryEnvironment = {
  preview: false, ownerPreview: false, practiceBoard: false, dev: false, webdriver: false,
};

function setup() {
  const environment = { ...normalEnvironment };
  let date = new Date('2026-12-01T23:59:59Z');
  const script = 'https://example.test/assets/index-Ab1234xy.js';
  const telemetry = createTelemetry({
    storage: localStorage,
    now: () => date,
    environment: () => environment,
    dimensions: () => ({ viewport: 'compact', authBucket: 'guest' }),
    findChunk: (url) => url === script ? 'index-Ab1234xy.js' : undefined,
  });
  return { telemetry, environment, script, setDate: (next: Date) => { date = next; } };
}

function readBuffer() {
  return localStorage.getItem(TELEMETRY_BUFFER_KEY);
}

afterEach(() => {
  localStorage.removeItem(TELEMETRY_BUFFER_KEY);
  localStorage.removeItem(TELEMETRY_PREFERENCE_KEY);
  localStorage.removeItem('conflux.telemetry.flush.v1');
  vi.unstubAllEnvs();
});

describe('端末内のテレメトリ', () => {
  it('UTC の日付が変わると前日分を保持して当日分を数える', () => {
    const { telemetry, setDate } = setup();
    telemetry.recordEvent('page_editor');
    telemetry.recordEvent('page_editor');
    setDate(new Date('2026-12-02T00:00:00Z'));
    telemetry.recordEvent('page_editor');
    expect(JSON.parse(readBuffer() ?? '')).toEqual([
      { schemaVersion: 1, date: '2026-12-01', appVersion: '0.1.153', viewport: 'compact', authBucket: 'guest', counts: { page_editor: 2 }, errors: [] },
      { schemaVersion: 1, date: '2026-12-02', appVersion: '0.1.153', viewport: 'compact', authBucket: 'guest', counts: { page_editor: 1 }, errors: [] },
    ]);
  });

  it('設定をオフにした時点で未送信分を破棄し、オンに戻すまで記録しない', () => {
    const { telemetry } = setup();
    telemetry.recordEvent('space_create_guest');
    expect(readBuffer()).not.toBeNull();
    setTelemetryEnabled(false);
    expect(readBuffer()).toBeNull();
    telemetry.recordEvent('space_create_guest');
    telemetry.recordError({ page: 'editor', area: 'window_error', reason: new Error() });
    expect(readBuffer()).toBeNull();
    setTelemetryEnabled(true);
    expect(readBuffer()).toBeNull();
    telemetry.recordEvent('space_create_guest');
    expect(JSON.parse(readBuffer() ?? '')).toMatchObject([{ counts: { space_create_guest: 1 } }]);
  });

  it('固定キーと許可された構造化情報だけを記録する', () => {
    const { telemetry, script } = setup();
    const error = Object.assign(new TypeError('private-message'), {
      code: 'private-code', name: 'private-name',
      stack: `TypeError: private-message\n    at private-function (${script}:12:34)`,
    });
    Reflect.apply(telemetry.recordEvent, undefined, ['private-search']);
    Reflect.apply(telemetry.recordEvent, undefined, ['part_add', { content: 'private-board', name: 'private-name' }]);
    Reflect.apply(telemetry.recordError, undefined, [{ page: 'private-page', area: 'auth', reason: error }]);
    telemetry.recordError({ page: 'editor', area: 'window_error', reason: error });
    telemetry.recordError({ page: 'editor', area: 'window_error', reason: error });
    expect(readBuffer()).not.toContain('private-');
    expect(JSON.parse(readBuffer() ?? '')).toEqual([expect.objectContaining({
      counts: { part_add: 1 },
      errors: [{
        count: 2,
        details: {
          page: 'editor', area: 'window_error', exceptionClass: 'Unknown',
          location: { chunk: 'index-Ab1234xy.js', line: 12, column: 34 },
          fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/),
        },
      }],
    })]);
  });

  it('ブラウザの例外と React の捕捉結果を記録し、他タブでオフにすると破棄する', () => {
    vi.stubEnv('DEV', false);
    const url = window.location.href;
    window.history.replaceState(null, '', '/?backend=production');
    const telemetry = startBrowserTelemetry({ page: () => 'help' });
    try {
      window.dispatchEvent(new ErrorEvent('error', {
        error: new TypeError('private-message'),
      }));
      window.dispatchEvent(Object.assign(new Event('unhandledrejection'), {
        reason: new RangeError('private-rejection'),
      }));
      telemetry.recordBoundaryError(new SyntaxError('private-boundary'));
      expect(readBuffer()).not.toContain('private-');
      expect(JSON.parse(readBuffer() ?? '')).toMatchObject([{
        errors: [
          { details: { page: 'help', area: 'window_error', exceptionClass: 'TypeError' } },
          { details: { page: 'help', area: 'unhandled_rejection', exceptionClass: 'RangeError' } },
          { details: { page: 'help', area: 'react_boundary', exceptionClass: 'SyntaxError' } },
        ],
      }]);
      localStorage.setItem(TELEMETRY_PREFERENCE_KEY, 'off');
      window.dispatchEvent(new StorageEvent('storage', { key: TELEMETRY_PREFERENCE_KEY, storageArea: localStorage }));
      expect(readBuffer()).toBeNull();
      telemetry.recordBoundaryError(new Error());
      expect(readBuffer()).toBeNull();
    } finally {
      telemetry.dispose();
      window.history.replaceState(null, '', url);
    }
  });

  it.each(Object.keys(normalEnvironment))('%s ではイベントと例外を記録しない', (key) => {
    const { telemetry, environment } = setup();
    Object.assign(environment, { [key]: true });
    telemetry.recordEvent('page_editor');
    telemetry.recordError({ page: 'editor', area: 'react_boundary', reason: new Error() });
    expect(readBuffer()).toBeNull();
  });
});

describe('未送信分の処理', () => {
  it('成功した差分だけを引き、送信中に増えた件数を保持する', async () => {
    const { telemetry, setDate } = setup();
    setDate(new Date());
    telemetry.recordEvent('page_editor');
    telemetry.recordEvent('page_editor');
    const send = vi.fn(async () => {
      telemetry.recordEvent('page_editor');
      return true;
    });
    await flushTelemetry({ storage: localStorage, canSend: () => true, canAcknowledge: () => true, send });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ counts: { page_editor: 2 } }), expect.any(Function));
    expect(JSON.parse(readBuffer() ?? '')).toMatchObject([{ counts: { page_editor: 1 } }]);
  });

  it('失敗した差分を保持し、同じ日の送信を3回の連続失敗で止める', async () => {
    const { telemetry, setDate } = setup();
    setDate(new Date());
    telemetry.recordEvent('page_editor');
    const send = vi.fn(async () => { throw new Error('offline'); });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await flushTelemetry({ storage: localStorage, canSend: () => true, canAcknowledge: () => true, send });
    }
    expect(send).toHaveBeenCalledTimes(3);
    expect(JSON.parse(readBuffer() ?? '')).toMatchObject([{ counts: { page_editor: 1 } }]);
  });

  it('release.ts のゲートが閉じている間は GA4 のスクリプトを読み込まず送信もしない', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-L44342JCDW');
    const url = window.location.href;
    window.history.replaceState(null, '', '/?backend=production');
    const telemetry = startBrowserTelemetry({ page: () => 'editor' });
    try {
      recordGaPageView('editor');
      expect(document.querySelector('script[src*="googletagmanager.com/gtag/js"]')).toBeNull();
      expect(window.gtag).toBeUndefined();
      expect(window.dataLayer).toBeUndefined();
    } finally {
      telemetry.dispose();
      window.history.replaceState(null, '', url);
    }
  });
});
