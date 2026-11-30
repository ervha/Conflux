import { describe, expect, it } from 'vitest';
import { ConnectType, CubeCategory, CubeType } from '@/domain';
import {
  buildPartCatalog,
  DEFAULT_CATALOG_FILTER,
  filterParts,
  hasActiveFilter,
} from '@/parts-catalog';

describe('filterParts', () => {
  const parts = buildPartCatalog();

  it('初期状態では全 20 種を返し、hasActiveFilter は false', () => {
    expect(hasActiveFilter(DEFAULT_CATALOG_FILTER)).toBe(false);
    expect(filterParts(parts, DEFAULT_CATALOG_FILTER)).toHaveLength(20);
    expect(hasActiveFilter({ ...DEFAULT_CATALOG_FILTER, query: '   ' })).toBe(false);
  });

  it('日本語名・内部 ID・コネクト種別・選択肢で検索でき、全角スペース区切りで AND 検索する', () => {
    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, query: 'logic_and' }).map((p) => p.id),
    ).toEqual([CubeType.logicAnd]);

    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, query: 'クエストクリア' }).map((p) => p.id),
    ).toEqual([CubeType.soundA]);

    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, query: 'increment_count' }).map((p) => p.id),
    ).toEqual([CubeType.counter]);

    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, query: 'タイマー　初期秒数' }).map((p) => p.id),
    ).toEqual([CubeType.timerB]);
  });

  it('促音の省略を含む候補を返し、完全一致と前方一致を優先する', () => {
    const filter = { ...DEFAULT_CATALOG_FILTER, query: 'フットスイッチ' };
    expect(filterParts([...parts].reverse(), filter).slice(0, 2).map((p) => p.id))
      .toEqual([CubeType.footSwitch, CubeType.footSwitchB]);

    const variant = { ...filter, query: 'ふとすいち' };
    expect(filterParts(parts, variant).map((p) => p.id)).toContain(CubeType.footSwitch);
    expect(filterParts(parts, variant, false)).toEqual([]);
  });

  it('分類で絞り込める', () => {
    const logic = filterParts(parts, {
      ...DEFAULT_CATALOG_FILTER,
      category: CubeCategory.logic,
    });
    expect(logic.map((p) => p.id)).toEqual([
      CubeType.logicAnd,
      CubeType.counter,
      CubeType.delay,
      CubeType.random,
    ]);
  });

  it('仕様確認状態で絞り込める', () => {
    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, status: 'verified' }),
    ).toHaveLength(0);
    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, status: 'documented' }),
    ).toHaveLength(14);
    expect(
      filterParts(parts, { ...DEFAULT_CATALOG_FILTER, status: 'unverified' }),
    ).toHaveLength(6);
  });

  it('送信条件・受信動作で絞り込める', () => {
    expect(
      filterParts(parts, {
        ...DEFAULT_CATALOG_FILTER,
        connectType: ConnectType.sendOn,
      }).map((p) => p.id),
    ).toEqual([CubeType.footSwitch, CubeType.footSwitchB, CubeType.accessSwitch]);

    expect(
      filterParts(parts, {
        ...DEFAULT_CATALOG_FILTER,
        connectType: ConnectType.playSoundEffect,
      }).map((p) => p.id),
    ).toEqual([CubeType.soundA, CubeType.soundB]);
  });

  it('複数条件を組み合わせて絞り込める', () => {
    const result = filterParts(parts, {
      query: '秒',
      category: CubeCategory.timerSound,
      status: 'documented',
      connectType: ConnectType.timerStart,
    });
    expect(result.map((p) => p.id)).toEqual([CubeType.timerA, CubeType.timerB]);
  });
});
