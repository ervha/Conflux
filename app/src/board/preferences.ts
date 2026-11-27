// 盤面の操作設定（40px 吸着、直角配線、ミニマップ表示）の保存と復元（評価ドキュメント P06）。
import type { BoardPreferences } from './types';

export const BOARD_PREFS_KEY = 'conflux.board.prefs.v1';

export const DEFAULT_BOARD_PREFERENCES: BoardPreferences = {
  snapToGrid: false,
  orthogonal: false,
  showMinimap: false,
};

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadBoardPreferences(storage: Pick<Storage, 'getItem'> | null = defaultStorage()): BoardPreferences {
  if (!storage) return DEFAULT_BOARD_PREFERENCES;
  try {
    const raw = storage.getItem(BOARD_PREFS_KEY);
    if (!raw) return DEFAULT_BOARD_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<Record<keyof BoardPreferences, unknown>>;
    return {
      snapToGrid: typeof parsed?.snapToGrid === 'boolean' ? parsed.snapToGrid : false,
      orthogonal: typeof parsed?.orthogonal === 'boolean' ? parsed.orthogonal : false,
      showMinimap: typeof parsed?.showMinimap === 'boolean' ? parsed.showMinimap : false,
    };
  } catch {
    return DEFAULT_BOARD_PREFERENCES;
  }
}

export function saveBoardPreferences(
  prefs: BoardPreferences,
  storage: Pick<Storage, 'setItem'> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(BOARD_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ストレージ容量上限やプライベートモード等では設定の保存失敗で画面を止めない。
  }
}
