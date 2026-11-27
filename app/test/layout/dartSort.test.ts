// Dart の List.sort の移植（src/layout/dartSort.ts）。
import { describe, expect, it } from 'vitest';
import { dartSort } from '@/layout/dartSort';

let seed = 7;
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe('dartSort', () => {
  it.each([0, 1, 2, 33, 34, 100, 1000])('%i 件を昇順に並べる（挿入ソートと quicksort の両方）', (n) => {
    const values = Array.from({ length: n }, () => Math.floor(random() * 50));
    const sorted = [...values];
    dartSort(sorted, (a, b) => a - b);
    expect(sorted).toEqual([...values].sort((a, b) => a - b));
  });

  it('33 件以下は安定（挿入ソート）', () => {
    const items = Array.from({ length: 33 }, (_, i) => ({ key: i % 3, i }));
    dartSort(items, (a, b) => a.key - b.key);
    for (let k = 1; k < items.length; k++) {
      if (items[k]!.key === items[k - 1]!.key) expect(items[k]!.i).toBeGreaterThan(items[k - 1]!.i);
    }
  });
});
