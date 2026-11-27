import { PER_PART, type Strategy } from '../src/layouts.ts';

export const MEASURED: { id: string; label: string; strategy: Strategy }[] = [
  { id: 'array', label: '1文書・配列（現行の再現）', strategy: { layout: 'array', tx: false } },
  { id: 'map', label: '1文書・マップ', strategy: { layout: 'map' } },
  { id: 'parts', label: 'パーツ単位の文書', strategy: PER_PART },
];
