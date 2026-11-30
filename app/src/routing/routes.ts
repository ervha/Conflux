// URL ルーティング（招待リンク /invite と起動・確認用オプション）の解決（P14・P16）。
import type { BoardDrawer } from '@/board/types';
import {
  buildInviteUrl,
  parseInviteUrl,
  type InviteInfo,
  type MemberRole,
  type Role,
  type ThemePreference,
} from '@/data';
import type { PresetId } from '@/preview/presets';

export type StorageKind = 'memory' | 'guest';
export type PreviewAuthKind = 'guest' | 'anonymous' | 'google';
export type AppDialogKind = 'none' | 'share' | 'auth' | 'migration' | 'settings' | 'create-space';
export type BackendOption = 'auto' | 'preview' | 'staging' | 'production' | 'emulator';

export interface InviteParams {
  readonly spaceId: string;
  readonly token: string;
  readonly role: MemberRole;
}

export interface AppLaunchOptions {
  readonly preset: PresetId;
  readonly role: Role | null;
  readonly theme: ThemePreference | null;
  readonly panel: BoardDrawer;
  readonly storage: StorageKind;
  readonly bench: boolean;
  readonly sidebarOpen: boolean;
  readonly auth: PreviewAuthKind | null;
  readonly dialog: AppDialogKind;
  readonly backend: BackendOption;
}

const VALID_PRESETS = new Set<PresetId>(['showcase', 'dense-300', 'sparse-300', 'fanout-300', 'empty']);
const VALID_ROLES = new Set<Role>(['owner', 'editor', 'viewer']);
const VALID_PANELS = new Set<BoardDrawer>(['none', 'checklist', 'timeline', 'diagnostics', 'history', 'channels']);
const VALID_THEMES = new Set<ThemePreference>(['light', 'dark', 'system']);
const VALID_AUTH_KINDS = new Set<PreviewAuthKind>(['guest', 'anonymous', 'google']);
const VALID_DIALOGS = new Set<AppDialogKind>(['none', 'share', 'auth', 'migration', 'settings', 'create-space']);
const VALID_BACKENDS = new Set<BackendOption>(['auto', 'preview', 'staging', 'production', 'emulator']);

export const DEFAULT_APP_BASE_PATH = '/';
const FALLBACK_APP_ORIGIN = 'https://conflux.reiun.com';

export function resolveAppBaseUrl(): string {
  return (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? DEFAULT_APP_BASE_PATH;
}

export function normalizeAppBasePath(baseUrl = DEFAULT_APP_BASE_PATH): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '/') return '/';
  return `${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}/`;
}

/** 現在の URL から招待パラメータ（/invite または ?view=invite）を解釈する。 */
export function parseInviteFromLocation(
  loc: Pick<Location, 'href' | 'search'>,
  baseUrl = DEFAULT_APP_BASE_PATH,
): InviteParams | null {
  const fromBase = parseInviteUrl(loc.href, baseUrl);
  if (fromBase) return fromBase;

  const fromRoot = parseInviteUrl(loc.href, '/');
  if (fromRoot) return fromRoot;

  try {
    const params = new URLSearchParams(loc.search);
    if (params.get('view') !== 'invite') return null;
    const spaceId = params.get('space');
    const token = params.get('token');
    const role = params.get('role');
    if (!spaceId || !token || (role !== 'editor' && role !== 'viewer')) return null;
    return { spaceId, token, role };
  } catch {
    return null;
  }
}

export function buildAppInviteUrl(invite: Pick<InviteInfo, 'spaceId' | 'token' | 'role'>): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : FALLBACK_APP_ORIGIN;
  return buildInviteUrl(origin, resolveAppBaseUrl(), invite);
}

/** 招待参加完了・キャンセル後にブラウザの履歴 URL を通常ルートへ戻す。 */
export function clearInviteFromHistory(baseUrl = DEFAULT_APP_BASE_PATH): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const targetPath = normalizeAppBasePath(baseUrl);
  const currentParams = new URLSearchParams(window.location.search);
  currentParams.delete('view');
  currentParams.delete('space');
  currentParams.delete('token');
  currentParams.delete('role');
  const query = currentParams.toString();
  const nextUrl = query ? `${targetPath}?${query}` : targetPath;
  window.history.replaceState(null, '', nextUrl);
}

export function readAppLaunchOptions(search?: string): AppLaunchOptions {
  const rawSearch = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const params = new URLSearchParams(rawSearch);
  const backendParam = params.get('backend') as BackendOption | null;
  const backend = backendParam && VALID_BACKENDS.has(backendParam) ? backendParam : 'auto';

  if (!import.meta.env.CONFLUX_PREVIEW) {
    return {
      preset: 'showcase',
      role: null,
      theme: null,
      panel: 'none',
      storage: 'memory',
      bench: false,
      sidebarOpen: true,
      auth: null,
      dialog: 'none',
      backend: backend === 'preview' ? 'auto' : backend,
    };
  }

  const presetParam = params.get('preset') as PresetId | null;
  const roleParam = params.get('role') as Role | null;
  const themeParam = params.get('theme') as ThemePreference | null;
  const panelParam = params.get('panel') as BoardDrawer | null;
  const storageParam = params.get('storage');
  const authParam = params.get('auth') as PreviewAuthKind | null;
  const dialogParam = params.get('dialog') as AppDialogKind | null;

  return {
    preset: presetParam && VALID_PRESETS.has(presetParam) ? presetParam : 'showcase',
    role: roleParam && VALID_ROLES.has(roleParam) ? roleParam : null,
    theme: themeParam && VALID_THEMES.has(themeParam) ? themeParam : null,
    panel: panelParam && VALID_PANELS.has(panelParam) ? panelParam : 'none',
    storage: storageParam === 'guest' ? 'guest' : 'memory',
    bench: params.has('bench'),
    sidebarOpen: params.get('sidebar') !== '0',
    auth: authParam && VALID_AUTH_KINDS.has(authParam) ? authParam : null,
    dialog: dialogParam && VALID_DIALOGS.has(dialogParam) ? dialogParam : 'none',
    backend,
  };
}
