// 移植元は Git 履歴の a88fe7cbff22710c6485b5a41695fdd54727c961 にある widget-ports.test.ts。
// 試作記録の保存先は docs/development.md を参照。
// 現行の検証テスト（test/widget_test.dart）のうち、試作Aの widget-ports.test.ts で
// 移植済みだった validatePart の2件。新しい ID とスキーマに合わせて書き換え、判定と文言は現行のまま確かめる。
import { describe, expect, it } from 'vitest';
import { ConnectType, CubeType, validatePart } from '@/domain';
import { part, rows } from './helpers';

describe('現行の検証テスト（移植）', () => {
  it('送信数の上限違反を検出する', () => {
    const errors = validatePart(
      part(CubeType.delay, {
        name: 'ディレイパーツ',
        connects: rows([ConnectType.sendActionInteract, 1], [ConnectType.sendActionInteract, 2]),
      }),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain('送信設定は最大 1 個まで');
  });

  it('混合キューブの条件1・2と、同じ受信種別の重複を検出する', () => {
    const name = '混合キューブ';
    expect(
      validatePart(
        part(CubeType.logicAnd, {
          name,
          connects: rows(
            [ConnectType.receiveCond1, 1],
            [ConnectType.receiveCond2, 2],
            [ConnectType.enable, 3],
            [ConnectType.show, 4],
          ),
        }),
      ),
    ).toEqual([]);

    const errors = validatePart(
      part(CubeType.logicAnd, {
        name,
        connects: rows(
          [ConnectType.receiveCond1, 1],
          [ConnectType.receiveCond1, 2],
          [ConnectType.enable, 3],
          [ConnectType.enable, 4],
        ),
      }),
    );
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors.some((e) => e.includes('条件1'))).toBe(true);
    expect(errors.some((e) => e.includes('有効化'))).toBe(true);
  });
});
