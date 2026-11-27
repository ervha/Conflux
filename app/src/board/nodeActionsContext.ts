// PartNode から盤面上のコンテキスト操作へアクセスするための軽量コンテキスト（ドラッグ中の不要な再描画を避ける）。
import { createContext, useContext } from 'react';

export interface NodeActions {
  readonly onOpenMenu: (partId: string, anchor: { x: number; y: number }) => void;
  readonly onEditPart?: (partId: string) => void;
  readonly connectable: boolean;
}

const NOOP_ACTIONS: NodeActions = {
  onOpenMenu: () => undefined,
  connectable: false,
};

export const NodeActionsContext = createContext<NodeActions>(NOOP_ACTIONS);

export function useNodeActions(): NodeActions {
  return useContext(NodeActionsContext);
}
