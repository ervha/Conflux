import { describe, expect, it } from 'vitest';
import { isOrderKey, keyBetween, keysBetween } from '@/data';

describe('orderKey', () => {
  it('正しいキーと不正なキーを見分ける', () => {
    expect(isOrderKey('V')).toBe(true);
    expect(isOrderKey('0V')).toBe(true);
    expect(isOrderKey('')).toBe(false);
    expect(isOrderKey('0')).toBe(false);
    expect(isOrderKey('V0')).toBe(false);
    expect(isOrderKey('a-b')).toBe(false);
  });

  it('末尾へ連続で追加しても昇順を保ち、キー長が急に伸びない', () => {
    const keys: string[] = [];
    let prev: string | null = null;
    for (let i = 0; i < 200; i++) {
      prev = keyBetween(prev, null);
      expect(isOrderKey(prev)).toBe(true);
      if (keys.length > 0) expect(keys[keys.length - 1]! < prev).toBe(true);
      keys.push(prev);
    }
    expect(Math.max(...keys.map((k) => k.length))).toBeLessThanOrEqual(8);
  });

  it('先頭へ連続で追加しても降順を保つ', () => {
    let next = keyBetween(null, null);
    for (let i = 0; i < 50; i++) {
      const earlier = keyBetween(null, next);
      expect(isOrderKey(earlier)).toBe(true);
      expect(earlier < next).toBe(true);
      next = earlier;
    }
  });

  it('2つのキーの間に繰り返し中点を入れられる', () => {
    let left = keyBetween(null, null);
    const right = keyBetween(left, null);
    for (let i = 0; i < 50; i++) {
      const mid = keyBetween(left, right);
      expect(isOrderKey(mid)).toBe(true);
      expect(left < mid).toBe(true);
      expect(mid < right).toBe(true);
      left = mid;
    }
  });

  it('keysBetween で複数個のキーを昇順に作れる', () => {
    expect(keysBetween(null, null, 0)).toEqual([]);
    const first = keysBetween(null, null, 1);
    expect(first).toHaveLength(1);

    const a = 'U';
    const b = 'V';
    const between = keysBetween(a, b, 25);
    expect(between).toHaveLength(25);
    for (let i = 0; i < between.length; i++) {
      expect(isOrderKey(between[i]!)).toBe(true);
      expect(a < between[i]!).toBe(true);
      expect(between[i]! < b).toBe(true);
      if (i > 0) expect(between[i - 1]! < between[i]!).toBe(true);
    }
  });

  it('不正な入力や逆順のキーでは例外を投げる', () => {
    expect(() => keyBetween('V0', null)).toThrow(RangeError);
    expect(() => keyBetween(null, 'bad-key')).toThrow(RangeError);
    expect(() => keyBetween('W', 'V')).toThrow(RangeError);
    expect(() => keyBetween('V', 'V')).toThrow(RangeError);
  });
});
