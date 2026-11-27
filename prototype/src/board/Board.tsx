import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ReactFlow,
  type EdgeTypes,
  type NodeTypes,
  type OnInit,
  type Viewport,
} from '@xyflow/react';
import { PartNode } from './PartNode.tsx';
import { useBoard, type PartFlowNode, type WireFlowEdge } from './store.ts';
import { GRID_SIZE } from './wiring.ts';
import { WireEdge } from './WireEdge.tsx';

const nodeTypes: NodeTypes = { part: PartNode };
const edgeTypes: EdgeTypes = { wire: WireEdge };

export interface BoardProps {
  /** 画面外のノードとエッジを DOM に置かない */
  cull?: boolean;
  /** 指定しなければ全体表示で開く */
  viewport?: Viewport;
  onInit?: OnInit<PartFlowNode, WireFlowEdge>;
}

export function Board({ cull = false, viewport, onInit }: BoardProps) {
  const nodes = useBoard((s) => s.nodes);
  const edges = useBoard((s) => s.edges);

  return (
    <ReactFlow<PartFlowNode, WireFlowEdge>
      onInit={onInit}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={useBoard.getState().onNodesChange}
      onNodeDragStop={(_event, _node, dragged) => useBoard.getState().commitPositions(dragged.map((n) => n.id))}
      onSelectionDragStop={(_event, dragged) => useBoard.getState().commitPositions(dragged.map((n) => n.id))}
      connectionMode={ConnectionMode.Loose}
      // 線を引く操作は現行にない。配線はチャンネル番号で作る
      nodesConnectable={false}
      edgesFocusable={false}
      deleteKeyCode={null}
      zoomOnDoubleClick={false}
      onlyRenderVisibleElements={cull}
      minZoom={0.05}
      maxZoom={4}
      {...(viewport ? { defaultViewport: viewport } : { fitView: true })}
    >
      <Background variant={BackgroundVariant.Lines} gap={GRID_SIZE} color="#e2e8f0" />
    </ReactFlow>
  );
}
