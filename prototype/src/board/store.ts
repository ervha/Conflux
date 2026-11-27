// 盤面の状態。パーツが正本で、React Flow のノードとエッジはそこから導出する。
import type { Edge, Node, NodeChangeset } from '@xyflow/react';
import { create } from 'zustand';
import * as engine from '../engine/engine.ts';
import { channelOf, type PartItem } from '../engine/model.ts';
import { NODE_WIDTH, nodeHeight } from './metrics.ts';
import { channelUsage, deriveWires, snapCoordinate, type Wire } from './wiring.ts';

export type PartFlowNode = Node<Record<string, never>, 'part'>;
export type WireData = Pick<Wire, 'channel' | 'sendIndex' | 'recvIndex'>;
export type WireFlowEdge = Edge<WireData, 'wire'>;

function toNode(part: PartItem): PartFlowNode {
  return {
    id: part.id,
    type: 'part',
    position: { x: part.x, y: part.y },
    // 画面外のノードを描かない場合に、測定前でも位置と大きさが分かるようにする
    initialWidth: NODE_WIDTH,
    initialHeight: nodeHeight(part),
    data: {},
  };
}

function toEdges(parts: readonly PartItem[], focusedChannel: number | null): WireFlowEdge[] {
  return deriveWires(parts, focusedChannel).map((w) => ({
    id: w.id,
    type: 'wire',
    source: w.sourceId,
    target: w.targetId,
    // React Flow はハンドルがないとエッジを描かない。実際の左右はエッジ側が位置から決める
    sourceHandle: `R${w.sendIndex}`,
    targetHandle: `L${w.recvIndex}`,
    data: { channel: w.channel, sendIndex: w.sendIndex, recvIndex: w.recvIndex },
  }));
}

export interface BoardStore {
  circuit: engine.Circuit;
  usage: ReturnType<typeof channelUsage>;
  nodes: PartFlowNode[];
  edges: WireFlowEdge[];
  focusedChannel: number | null;
  snapToGrid: boolean;
  orthogonal: boolean;
  speed: number;
  sim: engine.SimulationState;
  highlighted: ReadonlySet<string>;

  loadBoard(parts: readonly PartItem[]): void;
  onNodesChange(changes: NodeChangeset<PartFlowNode>): void;
  /** ドラッグの終了。現行と同じく、吸着はここでだけ行う。 */
  commitPositions(ids: readonly string[]): void;
  setFocus(channel: number | null): void;
  set(change: Partial<Pick<BoardStore, 'snapToGrid' | 'orthogonal' | 'speed'>>): void;
  toggleSimulation(): void;
  togglePause(): void;
  tapRow(partId: string, connectIndex: number, isSend: boolean): void;
  userTrigger(partId: string): void;
  step(): void;
  tick(): void;
  stepHistory(direction: -1 | 1): void;
}

const HIGHLIGHT_MS = 350;
const MESSAGE_MS = 2500;

export const useBoard = create<BoardStore>()((set, get) => {
  /** エンジンの結果を1回の更新で反映する（伝播の途中では再描画しない）。 */
  const apply = (result: engine.StepResult) => {
    if (result.state === get().sim) return;
    set({ sim: result.state, highlighted: result.activatedPartIds });
    if (result.activatedPartIds.size > 0) {
      setTimeout(() => {
        if (get().highlighted === result.activatedPartIds) set({ highlighted: new Set() });
      }, HIGHLIGHT_MS / get().speed);
    }
    if (result.messages.length > 0) {
      setTimeout(() => {
        const sim = result.messages.reduce(
          (state, m) => engine.clearDisplayMessage(state, m.partId, m.message),
          get().sim,
        );
        set({ sim });
      }, MESSAGE_MS);
    }
  };

  return {
    circuit: engine.compileCircuit([]),
    usage: channelUsage([]),
    nodes: [],
    edges: [],
    focusedChannel: null,
    snapToGrid: false,
    orthogonal: false,
    speed: 1,
    sim: engine.emptyState(),
    highlighted: new Set(),

    loadBoard(parts) {
      const circuit = engine.compileCircuit(parts);
      set({
        circuit,
        usage: channelUsage(parts),
        nodes: parts.map(toNode),
        edges: toEdges(parts, null),
        focusedChannel: null,
        sim: engine.syncWithParts(engine.emptyState(), circuit),
        highlighted: new Set(),
      });
    },

    onNodesChange(changes) {
      set({ nodes: changes.applyTo(get().nodes) });
    },

    commitPositions(ids) {
      const { snapToGrid, circuit } = get();
      const moved = new Set(ids);
      const positions = new Map<string, { x: number; y: number }>();
      const nodes = get().nodes.map((node) => {
        if (!moved.has(node.id)) return node;
        const position = snapToGrid
          ? { x: snapCoordinate(node.position.x), y: snapCoordinate(node.position.y) }
          : node.position;
        positions.set(node.id, position);
        return { ...node, position };
      });
      const parts = circuit.parts.map((p) => {
        const position = positions.get(p.id);
        return position ? { ...p, ...position } : p;
      });
      // 位置の変更では配線の組み合わせが変わらないので、エッジと未接続の判定は作り直さない
      set({ nodes, circuit: engine.compileCircuit(parts) });
    },

    setFocus(focusedChannel) {
      set({ focusedChannel, edges: toEdges(get().circuit.parts, focusedChannel) });
    },

    set: (change) => set(change),

    toggleSimulation() {
      set({ sim: engine.toggleSimulationMode(get().sim, get().circuit), highlighted: new Set() });
    },
    togglePause() {
      set({ sim: engine.togglePause(get().sim) });
    },
    tapRow(partId, connectIndex, isSend) {
      const { sim, circuit } = get();
      if (!sim.isSimulationMode) {
        const connect = circuit.partById.get(partId)?.connects[connectIndex];
        if (connect) get().setFocus(channelOf(connect));
        return;
      }
      const trigger = isSend ? engine.triggerPartChannelSend : engine.triggerPartChannelReceive;
      apply(trigger(sim, circuit, partId, connectIndex));
    },
    userTrigger(partId) {
      apply(engine.userTriggerPart(get().sim, get().circuit, partId));
    },
    step() {
      apply(engine.stepSignal(get().sim, get().circuit));
    },
    tick() {
      apply(engine.tick(get().sim, get().circuit, 0.1));
    },
    stepHistory(direction) {
      set({ sim: direction < 0 ? engine.stepBack(get().sim) : engine.stepForward(get().sim) });
    },
  };
});
