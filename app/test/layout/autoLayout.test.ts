// @vitest-environment node
// 自動整列（評価ドキュメント P05）。
// - 現行の Dart 版（AutoLayoutUtils.arrangeNodes）が出した座標と、全回路で一致すること
// - 座標のスナップショット（手で作った回路）
// - 整列はパーツの順序を変えず、座標だけを返すこと（評価ドキュメントの改善案）
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileCircuit } from '@/engine';
import { arrangeNodes, extractBaseName, extractGroupPrefix, nodeHeight } from '@/layout';
import { type DartLayout, type LayoutCase, toParts } from './legacy';

const read = <T>(name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8')) as T;
const cases = read<LayoutCase[]>('layout-cases.json');
const dart = new Map(read<DartLayout[]>('dart-layout.json').map((d) => [d.name, d]));

describe('現行の Dart 版との一致', () => {
  it('全回路の期待値がそろっている', () => {
    expect(cases.length).toBe(67);
    expect(dart.size).toBe(cases.length);
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s: 全パーツの座標が一致する', (_, testCase) => {
    const positions = arrangeNodes(toParts(testCase.parts));
    const expected = dart.get(testCase.name)!.positions;
    expect(positions.size).toBe(expected.length);
    for (const [id, x, y] of expected) {
      expect(positions.get(id), id).toEqual({ x, y });
    }
  });
});

describe('座標のスナップショット', () => {
  it.each(['single', 'isolated-only', 'chain', 'cycle-without-root', 'branches-and-pairs'])('%s', (name) => {
    const testCase = cases.find((c) => c.name === name)!;
    const positions = arrangeNodes(toParts(testCase.parts));
    expect(Object.fromEntries(positions)).toMatchSnapshot();
  });
});

describe('整列で順序を変えない', () => {
  it('結果はパーツの並び順のままで、座標だけを持つ', () => {
    for (const testCase of cases) {
      const parts = toParts(testCase.parts);
      const positions = arrangeNodes(parts);
      expect([...positions.keys()]).toEqual(parts.map((p) => p.id));
      for (const pos of positions.values()) expect(Object.keys(pos).sort()).toEqual(['x', 'y']);
    }
  });

  it('座標を当てても、エンジンが使うパーツの順序は変わらない（現行は連結成分の順に並べ替えていた）', () => {
    let reorderedByDart = 0;
    for (const testCase of cases) {
      const parts = toParts(testCase.parts);
      const positions = arrangeNodes(parts);
      const arranged = parts.map((p) => ({ ...p, ...positions.get(p.id)! }));
      expect(compileCircuit(arranged).parts.map((p) => p.id)).toEqual(compileCircuit(parts).parts.map((p) => p.id));
      const dartOrder = dart.get(testCase.name)!.positions.map(([id]) => id);
      if (dartOrder.join() !== parts.map((p) => p.id).join()) reorderedByDart++;
    }
    // 比べた回路の多くで、現行は順序を変えていた（シミュレーションの結果が変わりうる）
    expect(reorderedByDart).toBeGreaterThan(cases.length / 2);
  });

  it('入力の配列とパーツを書き換えない', () => {
    const parts = toParts(cases.find((c) => c.name === 'branches-and-pairs')!.parts);
    const before = JSON.stringify(parts);
    arrangeNodes(parts);
    expect(JSON.stringify(parts)).toBe(before);
  });
});

describe('名前の規則', () => {
  it.each([
    ['赤4_T', '赤4', '赤'],
    ['青1_切替', '青1', '青'],
    ['青3', '青', '青'],
    ['2F扉', '2F扉', '2F'],
    ['扉スイッチ', '扉', '扉'],
    ['宝箱', '宝箱', '宝'],
    ['  ', '', ''],
  ])('%s → ベース名 %s、グループ %s', (name, base, group) => {
    expect(extractBaseName(name)).toBe(base);
    expect(extractGroupPrefix(name)).toBe(group);
  });
});

describe('ノード寸法', () => {
  it('現行の固定値から高さを求める（行がなくても1行分、説明があれば 36px 足す）', () => {
    const [none, desc] = toParts(cases.find((c) => c.name === 'isolated-only')!.parts);
    expect(nodeHeight(none!)).toBe(156.5);
    expect(nodeHeight(desc!)).toBe(156.5 + 36);
  });
});
