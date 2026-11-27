import { describe, expect, it } from 'vitest';
import {
  BOARD_PREFS_KEY,
  DEFAULT_BOARD_PREFERENCES,
  loadBoardPreferences,
  saveBoardPreferences,
} from '@/board/preferences';

describe('preferences', () => {
  it('設定を保存・復元でき、破損した JSON は既定値へフォールバックする', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    expect(loadBoardPreferences(storage)).toEqual(DEFAULT_BOARD_PREFERENCES);

    saveBoardPreferences({ snapToGrid: true, orthogonal: true, showMinimap: false }, storage);
    expect(loadBoardPreferences(storage)).toEqual({
      snapToGrid: true,
      orthogonal: true,
      showMinimap: false,
    });

    map.set(BOARD_PREFS_KEY, '{broken json');
    expect(loadBoardPreferences(storage)).toEqual(DEFAULT_BOARD_PREFERENCES);
  });
});
