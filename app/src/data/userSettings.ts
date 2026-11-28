// 利用者個人の設定（P16: 外観テーマと盤面操作設定）のローカル保存・Firestore 同期。
// 自動保存のオンオフ設定は設けない（P16 決定: ログイン中は常に同期、ゲストは常に端末へ保存）。
import { doc, getDoc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';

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

function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function sanitizeBoardPreferences(raw: unknown, fallback: UserBoardPreferences): UserBoardPreferences {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Partial<Record<keyof UserBoardPreferences, unknown>>;
  return {
    snapToGrid: typeof r.snapToGrid === 'boolean' ? r.snapToGrid : fallback.snapToGrid,
    orthogonal: typeof r.orthogonal === 'boolean' ? r.orthogonal : fallback.orthogonal,
    showMinimap: typeof r.showMinimap === 'boolean' ? r.showMinimap : fallback.showMinimap,
  };
}

export function resolveThemeMode(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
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

export function loadLocalUserPreferences(
  storage: Pick<Storage, 'getItem'> | null = defaultStorage(),
): UserPreferences {
  if (!storage) return DEFAULT_USER_PREFERENCES;
  try {
    const raw = storage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<{ theme: unknown; board: unknown }>;
    return {
      theme: isValidThemePreference(parsed?.theme) ? parsed.theme : DEFAULT_USER_PREFERENCES.theme,
      board: sanitizeBoardPreferences(parsed?.board, DEFAULT_USER_PREFERENCES.board),
    };
  } catch {
    return DEFAULT_USER_PREFERENCES;
  }
}

export function saveLocalUserPreferences(
  prefs: UserPreferences,
  storage: Pick<Storage, 'setItem'> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ストレージ容量上限やプライベートモードでは設定保存失敗で画面を止めない。
  }
}

export async function loadUserPreferencesFromFirestore(
  db: Firestore,
  uid: string,
): Promise<Partial<UserPreferences> | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as { theme?: unknown; board?: unknown };
    const result: { theme?: ThemePreference; board?: UserBoardPreferences } = {};
    if (isValidThemePreference(data.theme)) result.theme = data.theme;
    if (data.board && typeof data.board === 'object') {
      result.board = sanitizeBoardPreferences(data.board, DEFAULT_USER_PREFERENCES.board);
    }
    return result;
  } catch {
    return null;
  }
}

export async function saveUserPreferencesToFirestore(
  db: Firestore,
  uid: string,
  prefs: UserPreferences,
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        theme: prefs.theme,
        board: prefs.board,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch {
    // 設定同期の失敗で編集・閲覧を止めない。
  }
}
