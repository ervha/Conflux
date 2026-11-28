import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_USER_PREFERENCES,
  deriveSpaceCapabilities,
  loadLocalUserPreferences,
  resolveFirebaseConfig,
  resolveThemeMode,
  saveLocalUserPreferences,
  type AuthState,
} from '@/data';
import { parseInviteFromLocation, readAppLaunchOptions } from '@/routing';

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
  it('招待 URL と ?view=invite を解釈し、不正な役割は拒否する', () => {
    expect(
      parseInviteFromLocation(
        {
          href: 'https://ngs.reiun.com/connect/invite?space=sp-1&token=tok-123&role=editor',
          search: '?space=sp-1&token=tok-123&role=editor',
        },
        '/connect',
      ),
    ).toEqual({ spaceId: 'sp-1', token: 'tok-123', role: 'editor' });

    expect(
      parseInviteFromLocation(
        {
          href: 'http://127.0.0.1:4173/connect/?view=invite&space=sp-2&token=tok-456&role=viewer',
          search: '?view=invite&space=sp-2&token=tok-456&role=viewer',
        },
        '/connect',
      ),
    ).toEqual({ spaceId: 'sp-2', token: 'tok-456', role: 'viewer' });

    expect(
      parseInviteFromLocation(
        {
          href: 'https://ngs.reiun.com/connect/invite?space=sp-1&token=tok-123&role=owner',
          search: '?space=sp-1&token=tok-123&role=owner',
        },
        '/connect',
      ),
    ).toBeNull();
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
  });

  it('resolveFirebaseConfig が preview/staging/emulator を解決する', () => {
    expect(resolveFirebaseConfig('preview', {})).toBeNull();
    expect(resolveFirebaseConfig('staging', {})?.config.projectId).toBe('conflux-test-23667');
    expect(resolveFirebaseConfig('emulator', {})?.emulator?.firestorePort).toBe(8089);
  });
});
