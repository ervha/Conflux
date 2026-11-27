// lib/core/constants/channel_colors.dart の移植（評価ドキュメント P16）。
// 64 色の固定表と 65 番以降の計算式は、利用者がチャンネルを見分ける手がかりとしてそのまま移す。
// バッジ文字色は背景の相対輝度から WCAG 2.1 AA（4.5:1 以上）を満たす側を選ぶ。

const CURATED = (
  '06B6D4 10B981 F59E0B EC4899 8B5CF6 3B82F6 EF4444 14B8A6 84CC16 F97316 A855F7 0EA5E9 E11D48 059669 D97706 6366F1 ' +
  '0284C7 34D399 FB923C C084FC 2DD4BF F43F5E EAB308 4F46E5 0D9488 65A30D EA580C 9333EA 2563EB BE185D 15803D 7C3AED ' +
  '0891B2 22C55E B45309 DB2777 7E22CE 1D4ED8 DC2626 0F766E 4D7C0F C2410C 6D28D9 0369A1 9F1239 047857 A16207 4338CA ' +
  '00ACC1 43A047 FFB300 E91E63 8E24AA 1E88E5 E53935 00897B 7CB342 FB8C00 5E35B1 039BE5 D81B60 2E7D32 FF8F00 3949AB'
).split(' ');

export function channelColor(channel: number): string {
  if (channel < 1) return '#006874';
  if (channel <= CURATED.length) return `#${CURATED[channel - 1]}`;
  const hue = (channel * 137.507764) % 360;
  const saturation = Math.min(0.95, Math.max(0.7, 0.74 + ((channel * 7) % 5) * 0.045));
  const lightness = Math.min(0.56, Math.max(0.4, 0.42 + ((channel * 11) % 4) * 0.04));
  return `hsl(${hue.toFixed(3)} ${(saturation * 100).toFixed(1)}% ${(lightness * 100).toFixed(1)}%)`;
}

type Rgb = readonly [number, number, number];

function hslToRgb(hDeg: number, sRatio: number, lRatio: number): Rgb {
  const h = ((hDeg % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * lRatio - 1)) * sRatio;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lRatio - c / 2;
  let r: number;
  let g: number;
  let b: number;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

export function parseCssColorToRgb(color: string): Rgb {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : hex;
    const n = Number.parseInt(full, 16);
    if (Number.isNaN(n)) return [0, 0, 0];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const hslMatch = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/i.exec(trimmed);
  if (hslMatch) {
    return hslToRgb(Number(hslMatch[1]), Number(hslMatch[2]) / 100, Number(hslMatch[3]) / 100);
  }
  return [0, 0, 0];
}

function linearize(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color: string): number {
  const [r, g, b] = parseCssColorToRgb(color);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(colorA: string, colorB: string): number {
  const l1 = relativeLuminance(colorA);
  const l2 = relativeLuminance(colorB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const DARK_BADGE_INK = '#000000';
const LIGHT_BADGE_INK = '#ffffff';

/** チャンネル色バッジの文字色。背景輝度に応じて白または黒を選び、4.5:1 以上の視認性を保つ。 */
export function channelBadgeTextColor(bgColor: string): typeof DARK_BADGE_INK | typeof LIGHT_BADGE_INK {
  const darkContrast = contrastRatio(DARK_BADGE_INK, bgColor);
  const lightContrast = contrastRatio(LIGHT_BADGE_INK, bgColor);
  return darkContrast >= lightContrast ? DARK_BADGE_INK : LIGHT_BADGE_INK;
}

/** 小さな盤面バッジ用に、元の色を保ちながら文字とのコントラストを 7:1 以上にする。 */
export function channelBadgeBackgroundColor(color: string): string {
  const ink = channelBadgeTextColor(color);
  if (contrastRatio(color, ink) >= 7) return color;

  const rgb = parseCssColorToRgb(color);
  const target = ink === DARK_BADGE_INK ? 255 : 0;
  let low = 0;
  let high = 256;
  const mixed = (amount: number) =>
    `#${rgb.map((component) => Math.round(component * 255 + (target - component * 255) * amount / 256)
      .toString(16).padStart(2, '0')).join('')}`;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (contrastRatio(mixed(mid), ink) >= 7) high = mid;
    else low = mid;
  }
  return mixed(high);
}
