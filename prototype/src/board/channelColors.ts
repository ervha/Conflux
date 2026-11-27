// lib/core/constants/channel_colors.dart の移植。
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
