// 盤面のノード寸法から求める値（lib/core/utils/sim_node_metrics.dart の移植。試作A の metrics.ts と同じ）。
// 配線の端点はこの固定寸法から計算し、DOM の実測には頼らない（評価ドキュメント P05）。
import type { Part } from '@/domain';
import { NODE } from '@/theme/dimensions';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 受信側（左）の端点の、ノードの左端からの位置。 */
export const LEFT_ANCHOR_X = NODE.cardPadding + NODE.rowPaddingX + NODE.anchorDiameter / 2;
/** 送信側（右）の端点の、ノードの左端からの位置。 */
export const RIGHT_ANCHOR_X = NODE.width - NODE.cardPadding - NODE.rowPaddingX - NODE.anchorDiameter / 2;

/** コネクト行より上の高さ（上の余白、バッジ、題名、区切り線、補足）。 */
const HEADER_HEIGHT =
  NODE.cardPadding +
  NODE.badgesHeight +
  NODE.badgesMargin +
  NODE.titleHeight +
  NODE.barMarginTop +
  NODE.barHeight +
  NODE.barMarginBottom +
  NODE.subInfoHeight +
  NODE.subInfoMargin;

/** rowIndex 番目（並び順の位置、0 始まり）のコネクト行の端点の、ノードの上端からの位置。 */
export function anchorY(rowIndex: number): number {
  return HEADER_HEIGHT + rowIndex * (NODE.rowHeight + NODE.rowMargin) + NODE.rowHeight / 2;
}

/** ノードの高さ。行がなくても1行分の高さを取り、説明があれば説明の欄を足す。 */
export function nodeHeight(part: Pick<Part, 'connects' | 'description'>): number {
  const rows = Math.max(1, Object.keys(part.connects).length);
  let h = HEADER_HEIGHT + NODE.cardPadding + rows * NODE.rowHeight + (rows - 1) * NODE.rowMargin;
  if (part.description.trim() !== '') h += NODE.descMargin + NODE.descHeight;
  return h;
}

export function sendAnchor(position: Point, rowIndex: number): Point {
  return { x: position.x + RIGHT_ANCHOR_X, y: position.y + anchorY(rowIndex) };
}

export function receiveAnchor(position: Point, rowIndex: number): Point {
  return { x: position.x + LEFT_ANCHOR_X, y: position.y + anchorY(rowIndex) };
}
