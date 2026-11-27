// Firestore の保存サイズの計算規則（公式ドキュメント「ストレージ サイズの計算」）による試算。
// 索引の容量は含まない。
function valueSize(value: unknown): number {
  if (value === null || typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return Buffer.byteLength(value) + 1;
  if (value instanceof Date) return 8;
  if (Array.isArray(value)) return value.reduce((sum: number, v) => sum + valueSize(v), 0);
  return Object.entries(value as object).reduce((sum, [k, v]) => sum + Buffer.byteLength(k) + 1 + valueSize(v), 0);
}

export function documentSize(path: string, data: object): number {
  const nameSize = path.split('/').reduce((sum, s) => sum + Buffer.byteLength(s) + 1, 0) + 16;
  return nameSize + valueSize(data) + 32;
}

/** マップの末端の項目数。自動の単一フィールド索引は、末端ごとに昇順と降順の2件を作る。 */
export function leafCount(value: unknown): number {
  if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
    return Object.values(value).reduce((sum: number, v) => sum + leafCount(v), 0);
  }
  return 1;
}
