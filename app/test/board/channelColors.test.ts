import { describe, expect, it } from 'vitest';
import { channelBadgeBackgroundColor, channelBadgeTextColor, channelColor, contrastRatio } from '@/board/channelColors';

describe('channelColors', () => {
  it('CH 1〜64 は固定色表、CH 65〜999 は動的 HSL を返し重複のない色味を保つ', () => {
    expect(channelColor(1)).toBe('#06B6D4');
    expect(channelColor(64)).toBe('#3949AB');
    expect(channelColor(0)).toBe('#006874');
    expect(channelColor(65)).toMatch(/^hsl\(/);
    expect(channelColor(999)).toMatch(/^hsl\(/);
  });

  it('CH 1〜999 すべてで背景色に対するバッジ文字色が WCAG AA (4.5:1) 以上を満たす', () => {
    for (let ch = 1; ch <= 999; ch += 1) {
      const bg = channelColor(ch);
      const fg = channelBadgeTextColor(bg);
      expect(contrastRatio(bg, fg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it('盤面バッジは全チャンネルと未接続色で文字とのコントラストが 7:1 以上', () => {
  const colors = ['#dc2626', ...Array.from({ length: 999 }, (_, index) => channelColor(index + 1))];
  for (const color of colors) {
    const background = channelBadgeBackgroundColor(color);
    expect(contrastRatio(background, channelBadgeTextColor(background))).toBeGreaterThanOrEqual(7);
  }
});
