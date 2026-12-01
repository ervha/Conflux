import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_USER_PREFERENCES,
  buildInviteUrl,
  deriveSpaceCapabilities,
  loadLocalUserPreferences,
  parseInviteUrl,
  resolveFirebaseConfig,
  resolveThemeMode,
  saveLocalUserPreferences,
  type AuthState,
} from '@/data';
import {
  clearInviteFromHistory,
  normalizeAppBasePath,
  parseInviteFromLocation,
  readAppLaunchOptions,
} from '@/routing';

const GUEST: AuthState = { kind: 'guest' };
const ANON: AuthState = { kind: 'anonymous', uid: 'anon-1' };
const GOOGLE: AuthState = { kind: 'google', uid: 'google-1', email: null, displayName: 'Test' };

describe('deriveSpaceCapabilities（権限導出）', () => {
  it('6つの認証・役割区分の権限表どおりに可否を返す（J3・J4・P12・P14）', () => {
    expect(deriveSpaceCapabilities({ role: 'owner', auth: GUEST, source: 'guest', supportsSharing: true })).toEqual({
      canEditContent: true,
      canRenameSpace: true,
      canDeleteSpace: true,
      canManageSharing: false,
      canLeaveSpace: false,
      canCreateCloudSpace: false,
      canCreateSpace: true,
      canImportSpace: true,
    });

    expect(deriveSpaceCapabilities({ role: 'editor', auth: ANON, source: 'cloud', supportsSharing: true })).toEqual({
      canEditContent: true,
      canRenameSpace: false,
      canDeleteSpace: false,
      canManageSharing: false,
      canLeaveSpace: true,
      canCreateCloudSpace: false,
      canCreateSpace: false,
      canImportSpace: false,
    });

    expect(deriveSpaceCapabilities({ role: 'viewer', auth: ANON, source: 'cloud', supportsSharing: true })).toEqual({
      canEditContent: false,
      canRenameSpace: false,
      canDeleteSpace: false,
      canManageSharing: false,
      canLeaveSpace: true,
      canCreateCloudSpace: false,
      canCreateSpace: false,
      canImportSpace: false,
    });

    expect(deriveSpaceCapabilities({ role: 'owner', auth: GOOGLE, source: 'cloud', supportsSharing: true })).toEqual({
      canEditContent: true,
      canRenameSpace: true,
      canDeleteSpace: true,
      canManageSharing: true,
      canLeaveSpace: false,
      canCreateCloudSpace: true,
      canCreateSpace: true,
      canImportSpace: true,
    });

    expect(deriveSpaceCapabilities({ role: 'editor', auth: GOOGLE, source: 'cloud', supportsSharing: true })).toEqual({
      canEditContent: true,
      canRenameSpace: false,
      canDeleteSpace: false,
      canManageSharing: false,
      canLeaveSpace: true,
      canCreateCloudSpace: true,
      canCreateSpace: true,
      canImportSpace: true,
    });

    expect(deriveSpaceCapabilities({ role: 'viewer', auth: GOOGLE, source: 'cloud', supportsSharing: true })).toEqual({
      canEditContent: false,
      canRenameSpace: false,
      canDeleteSpace: false,
      canManageSharing: false,
      canLeaveSpace: true,
      canCreateCloudSpace: true,
      canCreateSpace: true,
      canImportSpace: true,
    });
  });

  it('プレビューでゲスト中に閲覧者上書きした場合は編集・改名・削除をすべて止める', () => {
    expect(deriveSpaceCapabilities({ role: 'viewer', auth: GUEST, source: 'cloud', supportsSharing: true })).toMatchObject({
      canEditContent: false,
      canRenameSpace: false,
      canDeleteSpace: false,
      canManageSharing: false,
    });
  });
});

describe('userSettings（P16）', () => {
  it('設定を保存・復元でき、破損 JSON では既定値へ戻る', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    expect(loadLocalUserPreferences(storage)).toEqual(DEFAULT_USER_PREFERENCES);

    const next = {
      theme: 'dark' as const,
      board: { snapToGrid: true, orthogonal: true, showMinimap: true },
    };
    saveLocalUserPreferences(next, storage);
    expect(loadLocalUserPreferences(storage)).toEqual(next);

    store.set('conflux.user.prefs.v1', '{broken-json');
    expect(loadLocalUserPreferences(storage)).toEqual(DEFAULT_USER_PREFERENCES);
  });

  it('resolveThemeMode が system 時に prefers-color-scheme を参照する', () => {
    expect(resolveThemeMode('light')).toBe('light');
    expect(resolveThemeMode('dark')).toBe('dark');
    const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query.includes('dark'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
    try {
      expect(resolveThemeMode('system')).toBe('dark');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('routing & firebaseConfig', () => {
  it('招待 URL と ?view=invite をルート基準で解釈し、不正な役割は拒否する', () => {
    expect(
      parseInviteFromLocation({
        href: 'https://conflux.reiun.com/invite?space=sp-1&token=tok-123&role=editor',
        search: '?space=sp-1&token=tok-123&role=editor',
      }),
    ).toEqual({ spaceId: 'sp-1', token: 'tok-123', role: 'editor' });

    expect(
      parseInviteFromLocation({
        href: 'http://127.0.0.1:4173/?view=invite&space=sp-2&token=tok-456&role=viewer',
        search: '?view=invite&space=sp-2&token=tok-456&role=viewer',
      }),
    ).toEqual({ spaceId: 'sp-2', token: 'tok-456', role: 'viewer' });

    expect(
      parseInviteFromLocation({
        href: 'https://conflux.reiun.com/invite?space=sp-1&token=tok-123&role=owner',
        search: '?space=sp-1&token=tok-123&role=owner',
      }),
    ).toBeNull();
  });

  it('normalizeAppBasePath・buildInviteUrl・parseInviteUrl がルートおよびサブパスを正しく扱う', () => {
    expect(normalizeAppBasePath()).toBe('/');
    expect(normalizeAppBasePath('/')).toBe('/');
    expect(normalizeAppBasePath('/sub')).toBe('/sub/');
    expect(normalizeAppBasePath('sub/')).toBe('/sub/');

    const rootInviteUrl = buildInviteUrl('https://conflux.reiun.com', '/', {
      spaceId: 'sp-1',
      token: 'tok-123',
      role: 'editor',
    });
    expect(rootInviteUrl).toBe('https://conflux.reiun.com/invite?space=sp-1&token=tok-123&role=editor');
    expect(parseInviteUrl(rootInviteUrl)).toEqual({
      spaceId: 'sp-1',
      token: 'tok-123',
      role: 'editor',
    });

    const stagingInviteUrl = buildInviteUrl('https://conflux.reiun.com?backend=staging', '/', {
      spaceId: 'space-1', token: 'token-1', role: 'viewer',
    });
    const staging = new URL(stagingInviteUrl);
    expect(staging.pathname).toBe('/invite');
    expect(Object.fromEntries(staging.searchParams)).toEqual({ backend: 'staging', space: 'space-1', token: 'token-1', role: 'viewer' });

    const subInviteUrl = buildInviteUrl('https://example.com', '/sub', {
      spaceId: 'sp-2',
      token: 'tok-456',
      role: 'viewer',
    });
    expect(subInviteUrl).toBe('https://example.com/sub/invite?space=sp-2&token=tok-456&role=viewer');
    expect(parseInviteUrl(subInviteUrl, '/sub')).toEqual({
      spaceId: 'sp-2',
      token: 'tok-456',
      role: 'viewer',
    });
  });

  it('clearInviteFromHistory が招待パラメータだけを除いて backend=staging 等を維持する', () => {
    const prevUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', '/invite?space=sp-1&token=tok-123&role=editor&backend=staging');
    const spy = vi.spyOn(window.history, 'replaceState');
    try {
      clearInviteFromHistory();
      expect(spy).toHaveBeenCalledWith(null, '', '/?backend=staging');
      expect(`${window.location.pathname}${window.location.search}`).toBe('/?backend=staging');
    } finally {
      spy.mockRestore();
      window.history.replaceState(null, '', prevUrl || '/');
    }
  });

  it('readAppLaunchOptions が段階6の起動パラメータを読む', () => {
    expect(
      readAppLaunchOptions('?preset=empty&role=viewer&theme=dark&panel=channels&auth=anonymous&dialog=auth&backend=staging&sidebar=0'),
    ).toEqual({
      preset: 'empty',
      role: 'viewer',
      theme: 'dark',
      panel: 'channels',
      storage: 'memory',
      bench: false,
      sidebarOpen: false,
      auth: 'anonymous',
      dialog: 'auth',
      backend: 'staging',
    });

    expect(readAppLaunchOptions('?backend=production').backend).toBe('production');
  });

  it('resolveFirebaseConfig が preview/production/staging/emulator を解決し、設定不足でエラーを返す', () => {
    expect(resolveFirebaseConfig('preview', {})).toBeNull();
    expect(resolveFirebaseConfig('preview', { PROD: true, MODE: 'production' })).toBeNull();

    const prod = resolveFirebaseConfig('production', {});
    expect(prod?.config.projectId).toBe('conflux-ngs');
    expect(prod?.targetLabel).toBe('Firebase (本番: conflux-ngs)');

    expect(resolveFirebaseConfig('staging', {})?.config.projectId).toBe('conflux-test-23667');
    expect(resolveFirebaseConfig('emulator', {})?.emulator?.firestorePort).toBe(8089);

    expect(() => resolveFirebaseConfig('auto', { MODE: 'production' })).toThrow('Firebase の接続設定が不足しています');
    expect(() => resolveFirebaseConfig(undefined, { MODE: 'development' })).toThrow('Firebase の接続設定が不足しています');
    expect(resolveFirebaseConfig(undefined, { MODE: 'local-preview' })).toBeNull();

    const custom = resolveFirebaseConfig('auto', {
      PROD: true,
      MODE: 'production',
      VITE_FIREBASE_API_KEY: 'custom-key',
      VITE_FIREBASE_PROJECT_ID: 'custom-proj',
      VITE_FIREBASE_AUTH_DOMAIN: 'custom.firebaseapp.com',
      VITE_FIREBASE_APP_ID: '1:123:web:abc',
    });
    expect(custom?.config.projectId).toBe('custom-proj');
    expect(custom?.targetLabel).toBe('Firebase (custom-proj)');
  });

  it('resolveFirebaseConfig は本番モードでは staging/emulator/preview を無効化し、通常解決へ進む', () => {
    const prodEnv = {
      PROD: true,
      MODE: 'production',
      VITE_FIREBASE_API_KEY: 'prod-key',
      VITE_FIREBASE_PROJECT_ID: 'conflux-ngs',
      VITE_FIREBASE_AUTH_DOMAIN: 'conflux-ngs.firebaseapp.com',
      VITE_FIREBASE_APP_ID: '1:603678482901:web:prod',
    };

    try {
      vi.stubEnv('CONFLUX_PREVIEW', undefined);

      const fromStaging = resolveFirebaseConfig('staging', prodEnv);
      expect(fromStaging?.config.projectId).toBe('conflux-ngs');
      expect(fromStaging?.targetLabel).toBe('Firebase (conflux-ngs)');

      const fromEmulator = resolveFirebaseConfig('emulator', prodEnv);
      expect(fromEmulator?.config.projectId).toBe('conflux-ngs');
      expect(fromEmulator?.emulator).toBeUndefined();

      const fromPreview = resolveFirebaseConfig('preview', prodEnv);
      expect(fromPreview?.config.projectId).toBe('conflux-ngs');

      expect(() => resolveFirebaseConfig('staging', {})).toThrow('Firebase の接続設定が不足しています');
      expect(() => resolveFirebaseConfig('emulator', {})).toThrow('Firebase の接続設定が不足しています');
      expect(() => resolveFirebaseConfig(undefined, { MODE: 'local-preview' })).toThrow('Firebase の接続設定が不足しています');

      const explicitProd = resolveFirebaseConfig('production', {});
      expect(explicitProd?.config.projectId).toBe('conflux-ngs');
      expect(explicitProd?.targetLabel).toBe('Firebase (本番: conflux-ngs)');

      vi.stubEnv('CONFLUX_PREVIEW', '1');
      expect(resolveFirebaseConfig('staging', prodEnv)?.config.projectId).toBe('conflux-test-23667');
      expect(resolveFirebaseConfig('emulator', prodEnv)?.emulator?.firestorePort).toBe(8089);
      expect(resolveFirebaseConfig('preview', prodEnv)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
