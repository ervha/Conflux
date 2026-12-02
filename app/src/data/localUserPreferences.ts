export type ThemePreference = 'light' | 'dark' | 'system';

export interface UserBoardPreferences {
  readonly snapToGrid: boolean;
  readonly orthogonal: boolean;
  readonly showMinimap: boolean;
}

export interface UserPreferences {
  readonly theme: ThemePreference;
  readonly board: UserBoardPreferences;
}

export const USER_PREFS_STORAGE_KEY = 'conflux.user.prefs.v1';

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'light',
  board: {
    snapToGrid: false,
    orthogonal: false,
    showMinimap: false,
  },
};

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function sanitizeBoardPreferences(raw: unknown, fallback: UserBoardPreferences): UserBoardPreferences {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Partial<Record<keyof UserBoardPreferences, unknown>>;
  return {
    snapToGrid: typeof r.snapToGrid === 'boolean' ? r.snapToGrid : fallback.snapToGrid,
    orthogonal: typeof r.orthogonal === 'boolean' ? r.orthogonal : fallback.orthogonal,
    showMinimap: typeof r.showMinimap === 'boolean' ? r.showMinimap : fallback.showMinimap,
  };
}

export const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';

export function resolveThemeMode(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia(SYSTEM_DARK_QUERY).matches ? 'dark' : 'light';
  }
  return 'light';
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

// Catalog changes are device-local and take precedence over a cached account theme.
type LocalCatalogPreferences = {
  readonly catalogThemeOverride?: true;
  readonly catalogFuzzySearch?: boolean;
  readonly propagationRoundMs?: number;
};

export const DEFAULT_CATALOG_FUZZY_SEARCH = true;

export function loadLocalUserPreferences(
  storage: Pick<Storage, 'getItem'> | null = defaultStorage(),
): UserPreferences & LocalCatalogPreferences {
  if (!storage) return DEFAULT_USER_PREFERENCES;
  try {
    const raw = storage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<{ theme: unknown; board: unknown; catalogThemeOverride: unknown; catalogFuzzySearch: unknown; propagationRoundMs: unknown }>;
    return {
      theme: isValidThemePreference(parsed?.theme) ? parsed.theme : DEFAULT_USER_PREFERENCES.theme,
      board: sanitizeBoardPreferences(parsed?.board, DEFAULT_USER_PREFERENCES.board),
      ...(typeof parsed?.propagationRoundMs === 'number' && Number.isInteger(parsed.propagationRoundMs) && parsed.propagationRoundMs >= 100 && parsed.propagationRoundMs <= 300
        ? { propagationRoundMs: parsed.propagationRoundMs } : {}),
      ...(typeof parsed?.catalogFuzzySearch === 'boolean'
        ? { catalogFuzzySearch: parsed.catalogFuzzySearch }
        : {}),
      ...(parsed?.catalogThemeOverride === true && isValidThemePreference(parsed.theme)
        ? { catalogThemeOverride: true }
        : {}),
    };
  } catch {
    return DEFAULT_USER_PREFERENCES;
  }
}

export function saveLocalUserPreferences(
  prefs: UserPreferences & LocalCatalogPreferences,
  storage: Pick<Storage, 'setItem'> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ストレージ容量上限やプライベートモードでは設定保存失敗で画面を止めない。
  }
}

export function watchSystemTheme(onChange: () => void): () => void {
  const media = typeof window === 'undefined' ? undefined : window.matchMedia?.(SYSTEM_DARK_QUERY);
  media?.addEventListener?.('change', onChange);
  return () => media?.removeEventListener?.('change', onChange);
}

export const TELEMETRY_PREFERENCE_KEY = 'conflux.user.telemetry.v1';
const telemetryPreferenceListeners = new Set<() => void>();
let unsavedTelemetryPreference: boolean | undefined;

export function loadLocalTelemetryEnabled(
  storage: Pick<Storage, 'getItem'> | null = defaultStorage(),
): boolean {
  try {
    return storage !== null && storage.getItem(TELEMETRY_PREFERENCE_KEY) !== 'off';
  } catch {
    return false;
  }
}

export function getLocalTelemetryEnabled(): boolean {
  return unsavedTelemetryPreference ?? loadLocalTelemetryEnabled();
}

export function saveLocalTelemetryEnabled(enabled: boolean): void {
  const storage = defaultStorage();
  unsavedTelemetryPreference = enabled;
  try {
    storage?.setItem(TELEMETRY_PREFERENCE_KEY, enabled ? 'on' : 'off');
    if (storage) unsavedTelemetryPreference = undefined;
  } catch {
    // 保存できない場合も、このタブでは設定を反映する。
  }
  telemetryPreferenceListeners.forEach((listener) => listener());
}

export function subscribeLocalTelemetryEnabled(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea !== defaultStorage()) return;
    if (event.key !== null && event.key !== TELEMETRY_PREFERENCE_KEY) return;
    unsavedTelemetryPreference = undefined;
    listener();
  };
  telemetryPreferenceListeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    telemetryPreferenceListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}
