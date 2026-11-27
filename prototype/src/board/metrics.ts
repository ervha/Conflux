// lib/core/utils/sim_node_metrics.dart の移植。配線の端点はこの固定寸法から計算する。
import type { PartItem } from '../engine/model.ts';

export const NODE_WIDTH = 290;
export const CARD_PADDING = 12;
export const BADGES_HEIGHT = 22;
export const BADGES_MARGIN = 6;
export const TITLE_HEIGHT = 26;
export const BAR_MARGIN_TOP = 4;
export const BAR_HEIGHT = 2.5;
export const BAR_MARGIN_BOTTOM = 6;
export const SUB_INFO_HEIGHT = 16;
export const SUB_INFO_MARGIN = 8;
export const ROW_HEIGHT = 42;
export const ROW_MARGIN = 6;
export const ROW_PADDING_X = 8;
export const ANCHOR_DIAMETER = 8;
export const DESC_HEIGHT = 30;
export const DESC_MARGIN = 6;

export const LEFT_ANCHOR_X = CARD_PADDING + ROW_PADDING_X + ANCHOR_DIAMETER / 2;
export const RIGHT_ANCHOR_X = NODE_WIDTH - LEFT_ANCHOR_X;

const HEADER_HEIGHT =
  CARD_PADDING +
  BADGES_HEIGHT +
  BADGES_MARGIN +
  TITLE_HEIGHT +
  BAR_MARGIN_TOP +
  BAR_HEIGHT +
  BAR_MARGIN_BOTTOM +
  SUB_INFO_HEIGHT +
  SUB_INFO_MARGIN;

export function anchorY(connectIndex: number): number {
  return HEADER_HEIGHT + connectIndex * (ROW_HEIGHT + ROW_MARGIN) + ROW_HEIGHT / 2;
}

export function nodeHeight(part: PartItem): number {
  const rows = Math.max(1, part.connects.length);
  let h = HEADER_HEIGHT + CARD_PADDING + rows * ROW_HEIGHT + (rows - 1) * ROW_MARGIN;
  if (part.description.trim() !== '') h += DESC_MARGIN + DESC_HEIGHT;
  return h;
}
