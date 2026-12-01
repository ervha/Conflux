import type { SpaceContent } from '@/data/model';
// 盤面（P06）の公開境界型と定数。段階5の編集 UI との接続口もここで定義する。
import type { Edge, Node } from '@xyflow/react';
import type { TemplateStorage } from '@/templates/storage';

/** 簡略表示（LOD）へ切り替える拡大倍率の閾値（評価ドキュメント P06）。 */
export const LOD_ZOOM_THRESHOLD = 0.4;

/** シミュレーション速度の選択肢（現行どおり 0.5 / 1 / 2 / 5 倍）。 */
export const SIM_SPEEDS = [0.5, 1, 2, 5] as const;
export type SimSpeed = (typeof SIM_SPEEDS)[number];

/** 盤面の右側に開く補助ドロワーの種類。 */
export type BoardDrawer = 'none' | 'checklist' | 'timeline' | 'diagnostics' | 'history' | 'channels' | 'templates';

/** 端末内に保存する盤面の操作設定（評価ドキュメント P06）。 */
export interface BoardPreferences {
  readonly snapToGrid: boolean;
  readonly orthogonal: boolean;
  readonly showMinimap: boolean;
}

export type PartFlowNode = Node<Record<string, never>, 'part'>;

export interface WireEdgeData {
  readonly channel: number;
  readonly sendIndex: number;
  readonly recvIndex: number;
  readonly [key: string]: unknown;
}

export type WireFlowEdge = Edge<WireEdgeData, 'wire'>;

export type DuplicateVersion = (target: {
  readonly id: string;
  readonly content: SpaceContent;
}) => Promise<void>;

export interface BoardWorkspaceProps {
  readonly onDuplicateVersion?: DuplicateVersion;
  readonly fullscreen?: boolean;
  readonly onFullscreenChange?: (fullscreen: boolean) => void;
  readonly personalTemplates?: TemplateStorage;
  readonly sharedTemplates?: TemplateStorage | null;
  /** 段階5で追加するパーツ編集シート・画面を開くための境界コールバック。 */
  readonly onEditPart?: (partId: string) => void;
  /** 表示テーマ（PNG/SVG エクスポートやミニマップの配色に使う）。 */
  readonly theme?: 'light' | 'dark';
}
