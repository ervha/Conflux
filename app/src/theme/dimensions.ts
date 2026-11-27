/**
 * 寸法の定数の置き場（1か所）。
 *
 * 盤面のノード寸法は現行の Flutter 版（lib/core/utils/sim_node_metrics.dart）の固定値。
 * 配線の端点はこの値から計算するため、DOM の実測には頼らない（評価文書 P05）。
 * 端点や高さは src/layout/nodeMetrics.ts が、この定数から求める。
 * デザインの作り直し（J11）で寸法を変えるときは、この定数だけを変える。
 */
export const NODE = {
  width: 290,
  cardPadding: 12,
  badgesHeight: 22,
  badgesMargin: 6,
  titleHeight: 26,
  barMarginTop: 4,
  barHeight: 2.5,
  barMarginBottom: 6,
  subInfoHeight: 16,
  subInfoMargin: 8,
  rowHeight: 42,
  rowMargin: 6,
  rowPaddingX: 8,
  anchorDiameter: 8,
  descHeight: 30,
  descMargin: 6,
} as const;

/** 画面の外枠の寸法（px）。値は仮。デザインの作り直しで決める。 */
export const SHELL = {
  headerHeight: 56,
  sidebarWidth: 240,
} as const;
