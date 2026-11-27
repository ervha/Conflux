// 自動整列・診断・チャンネルの集計で共通に使う小さな部品。
import { type OrderedConnectRow, type Part, sortConnectRows } from '@/domain';

/** 文字列を文字コード順で比べる（Dart の String.compareTo と同じ。localeCompare は使わない）。 */
export function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** パーツのコネクト行を並び順で返す。 */
export function sortedRows(part: Part): OrderedConnectRow[] {
  return sortConnectRows(part.connects);
}
