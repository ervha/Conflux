// 利用者個人の設定（P16: 外観テーマと盤面操作設定）のローカル保存・Firestore 同期。
// 自動保存のオンオフ設定は設けない（P16 決定: ログイン中は常に同期、ゲストは常に端末へ保存）。
import { doc, getDoc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';

import {
  DEFAULT_USER_PREFERENCES,
  isValidThemePreference,
  sanitizeBoardPreferences,
  type ThemePreference,
  type UserBoardPreferences,
  type UserPreferences,
} from './localUserPreferences';

export {
  DEFAULT_USER_PREFERENCES,
  USER_PREFS_STORAGE_KEY,
  loadLocalUserPreferences,
  resolveThemeMode,
  saveLocalUserPreferences,
  watchSystemTheme,
  type ThemePreference,
  type UserBoardPreferences,
  type UserPreferences,
} from './localUserPreferences';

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
  prefs: Partial<UserPreferences>,
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ...prefs,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch {
    // 設定同期の失敗で編集・閲覧を止めない。
  }
}
