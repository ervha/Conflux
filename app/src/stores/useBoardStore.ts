// 盤面（P06）の表示・シミュレーション状態ストア。
// 回路データの正本は useSpaceStore に置き、盤面用のノード・エッジ・診断はここから導出する。
import type { NodeChangeset } from '@xyflow/react';
import { create } from 'zustand';
import { diagnose, hasUnconnectedChannel, type Diagnostic } from '@/analysis';
import type { Command, DispatchResult } from '@/data';
import { loadLocalUserPreferences, saveLocalUserPreferences } from '@/data/localUserPreferences';
import type { Part } from '@/domain';
import * as engine from '@/engine';
import {
  WIRE_HANDLE_ID,
  channelUsage,
  deriveWires,
  nodeHeight,
  snapCoordinate,
  wirelessChannels,
  type ChannelUsage,
  type Point,
} from '@/layout';
import { loadBoardPreferences, saveBoardPreferences } from '@/board/preferences';
import type { BoardDrawer, BoardPreferences, PartFlowNode, SimSpeed, WireFlowEdge } from '@/board/types';
import { recordTelemetryEvent } from '@/telemetry/browser';
import type { TelemetryEvent } from '@/telemetry/schema';
import { NODE } from '@/theme/dimensions';

const HIGHLIGHT_MS = 350;
const MESSAGE_MS = 2500;

const DRAWER_TELEMETRY: Partial<Record<BoardDrawer, TelemetryEvent>> = {
  checklist: 'drawer_checklist',
  diagnostics: 'drawer_diagnostics',
  timeline: 'drawer_timeline',
  history: 'drawer_history',
};

function toFlowNode(part: Part, selected = false): PartFlowNode {
  return {
    id: part.id,
    type: 'part',
    className: 'nokey',
    position: { x: part.x, y: part.y },
    selected,
    initialWidth: NODE.width,
    initialHeight: nodeHeight(part),
    data: {},
  };
}

function toFlowEdges(parts: readonly Part[], focusedChannel: number | null): WireFlowEdge[] {
  return deriveWires(parts, focusedChannel).map((w) => ({
    id: w.id,
    type: 'wire',
    className: 'nokey',
    source: w.sourceId,
    target: w.targetId,
    sourceHandle: WIRE_HANDLE_ID,
    targetHandle: WIRE_HANDLE_ID,
    data: { channel: w.channel, sendIndex: w.sendIndex, recvIndex: w.recvIndex },
  }));
}

export interface BoardStoreState extends BoardPreferences {
  readonly circuit: engine.Circuit;
  readonly usage: ChannelUsage;
  readonly wireless: ReadonlySet<number>;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasUnconnected: boolean;
  readonly nodes: PartFlowNode[];
  readonly edges: WireFlowEdge[];
  readonly focusedChannel: number | null;
  readonly activeDrawer: BoardDrawer;
  readonly persistPreferences: boolean;
  readonly sim: engine.SimulationState;
  readonly speed: SimSpeed;
  readonly propagationRoundMs: number;
  setPropagationRoundMs: (value: number, persist?: boolean) => void;
  readonly highlighted: ReadonlySet<string>;

  syncParts: (parts: readonly Part[], options?: { readonly resetSimulation?: boolean; readonly selectIds?: ReadonlySet<string> }) => void;
  selectPart: (partId: Part['id'] | null) => void;
  togglePartSelection: (partId: Part['id']) => void;
  onNodesChange: (changes: NodeChangeset<PartFlowNode>) => void;
  commitPositions: (
    ids: readonly string[],
    dispatch: (command: Command) => DispatchResult,
    canEdit: boolean,
  ) => void;
  setFocus: (channel: number | null) => void;
  toggleFocus: (channel: number) => void;
  setPreference: <K extends keyof BoardPreferences>(key: K, value: BoardPreferences[K]) => void;
  setActiveDrawer: (drawer: BoardDrawer) => void;
  toggleDrawer: (drawer: Exclude<BoardDrawer, 'none'>) => void;
  setSpeed: (speed: SimSpeed) => void;
  toggleSimulation: () => void;
  togglePause: () => void;
  resetSimulation: () => void;
  step: () => void;
  tick: (dtMs: number) => void;
  tapRow: (partId: string, rowId: string, isSend: boolean, channel: number) => void;
  userTrigger: (partId: string) => void;
  seekHistory: (index: number) => void;
  stepHistory: (direction: -1 | 1) => void;
}

export const useBoardStore = create<BoardStoreState>()((set, get) => {
  const initialPrefs = loadBoardPreferences();
  let highlightTimer: ReturnType<typeof setTimeout> | undefined;
  const messageTimers = new Set<ReturnType<typeof setTimeout>>();

  const clearTimers = () => {
    clearTimeout(highlightTimer);
    highlightTimer = undefined;
    for (const t of messageTimers) clearTimeout(t);
    messageTimers.clear();
  };

  const applyStepResult = (result: engine.StepResult) => {
    if (result.state === get().sim) return;
    set({ sim: result.state, ...(result.activatedPartIds.size > 0 && { highlighted: result.activatedPartIds }) });

    if (result.activatedPartIds.size > 0) {
      clearTimeout(highlightTimer);
      const activeSet = result.activatedPartIds;
      highlightTimer = setTimeout(() => {
        if (get().highlighted === activeSet) set({ highlighted: new Set() });
      }, Math.max(80, Math.round(HIGHLIGHT_MS / get().speed)));
    }

    if (result.messages.length > 0) {
      const timer = setTimeout(() => {
        messageTimers.delete(timer);
        const nextSim = result.messages.reduce(
          (state, m) => engine.clearDisplayMessage(state, m.partId, m.message),
          get().sim,
        );
        if (nextSim !== get().sim) set({ sim: nextSim });
      }, MESSAGE_MS);
      messageTimers.add(timer);
    }
  };

  return {
    circuit: engine.compileCircuit([]),
    usage: channelUsage([]),
    wireless: new Set(),
    diagnostics: [],
    hasUnconnected: false,
    nodes: [],
    edges: [],
    focusedChannel: null,
    activeDrawer: 'none',
    ...initialPrefs,
    persistPreferences: true,
    sim: engine.emptyState(),
    speed: 1,
    propagationRoundMs: loadLocalUserPreferences().propagationRoundMs ?? engine.PROPAGATION_ROUND_MS,
    setPropagationRoundMs: (value, persist = true) => {
      if (!Number.isInteger(value) || value < 100 || value > 300) return;
      const { sim, propagationRoundMs } = get();
      const deliveries = sim.deliveries.map((delivery) => ({
        ...delivery,
        arrivesAtMs: sim.timeMs + Math.round((delivery.arrivesAtMs - sim.timeMs) * value / propagationRoundMs),
      }));
      set({ propagationRoundMs: value, sim: { ...sim, deliveries } });
      if (persist) saveLocalUserPreferences({ ...loadLocalUserPreferences(), propagationRoundMs: value });
    },
    highlighted: new Set(),

    syncParts: (parts, options = {}) => {
      const resetSim = options.resetSimulation === true;
      if (resetSim) clearTimers();
      const circuit = engine.compileCircuit(parts);
      const selectedIds = options.selectIds ?? new Set(resetSim ? [] : get().nodes.filter((n) => n.selected).map((n) => n.id));
      const nextFocused = resetSim ? null : get().focusedChannel;
      const diagnostics = diagnose(circuit.parts);
      const baseSim = resetSim ? engine.emptyState() : get().sim;
      set({
        circuit,
        usage: channelUsage(circuit.parts),
        wireless: wirelessChannels(circuit.parts),
        diagnostics,
        hasUnconnected: hasUnconnectedChannel(diagnostics),
        nodes: circuit.parts.map((p) => toFlowNode(p, selectedIds.has(p.id))),
        edges: toFlowEdges(circuit.parts, nextFocused),
        focusedChannel: nextFocused,
        sim: engine.syncWithParts(baseSim, circuit),
        ...(resetSim ? { highlighted: new Set<string>() } : {}),
      });
    },

    selectPart: (partId) => {
      const { nodes } = get();
      if (partId !== null && !nodes.some((node) => node.id === partId)) return;
      set({
        nodes: nodes.map((node) => {
          const selected = node.id === partId;
          return Boolean(node.selected) === selected ? node : { ...node, selected };
        }),
      });
    },

    togglePartSelection: (partId) => {
      set(({ nodes }) => ({
        nodes: nodes.map((node) => node.id === partId ? { ...node, selected: !node.selected } : node),
      }));
    },

    onNodesChange: (changes) => {
      set({ nodes: changes.applyTo(get().nodes) });
    },

    commitPositions: (ids, dispatch, canEdit) => {
      const { snapToGrid, circuit, nodes } = get();
      const movedIds = new Set(ids);
      if (movedIds.size === 0) return;

      if (!canEdit) {
        // 閲覧専用ではドラッグ後の位置を元の正本座標へ戻す。
        set({
          nodes: nodes.map((node) => {
            const part = circuit.partById.get(node.id);
            if (!part || !movedIds.has(node.id)) return node;
            return { ...node, position: { x: part.x, y: part.y } };
          }),
        });
        return;
      }

      const positions = new Map<string, Point>();
      const nextNodes = nodes.map((node) => {
        if (!movedIds.has(node.id)) return node;
        const pos: Point = snapToGrid
          ? { x: snapCoordinate(node.position.x), y: snapCoordinate(node.position.y) }
          : { x: node.position.x, y: node.position.y };
        const part = circuit.partById.get(node.id);
        if (part && (part.x !== pos.x || part.y !== pos.y)) {
          positions.set(node.id, pos);
        }
        return { ...node, position: { x: pos.x, y: pos.y } };
      });
      set({ nodes: nextNodes });

      if (positions.size === 0) return;
      if (positions.size === 1) {
        const [id, pos] = [...positions.entries()][0]!;
        dispatch({ type: 'movePart', id, x: pos.x, y: pos.y });
      } else {
        dispatch({ type: 'moveParts', positions });
      }
    },

    setFocus: (focusedChannel) => {
      if (get().focusedChannel === focusedChannel) return;
      set({ focusedChannel, edges: toFlowEdges(get().circuit.parts, focusedChannel) });
    },

    toggleFocus: (channel) => {
      const next = get().focusedChannel === channel ? null : channel;
      get().setFocus(next);
    },

    setPreference: (key, value) => {
      const nextPrefs: BoardPreferences = {
        snapToGrid: get().snapToGrid,
        orthogonal: get().orthogonal,
        showMinimap: get().showMinimap,
        [key]: value,
      };
      if (get().persistPreferences) saveBoardPreferences(nextPrefs);
      set({ [key]: value });
    },

    setActiveDrawer: (activeDrawer) => {
      const prev = get().activeDrawer;
      set({ activeDrawer });
      if (activeDrawer !== prev) {
        const event = DRAWER_TELEMETRY[activeDrawer];
        if (event) recordTelemetryEvent(event);
      }
    },

    toggleDrawer: (drawer) => {
      const next = get().activeDrawer === drawer ? 'none' : drawer;
      get().setActiveDrawer(next);
    },

    setSpeed: (speed) => {
      if (get().speed === speed) return;
      set({ speed });
      recordTelemetryEvent('sim_speed_change');
    },

    toggleSimulation: () => {
      clearTimers();
      const wasSim = get().sim.isSimulationMode;
      const sim = engine.toggleSimulationMode(get().sim, get().circuit);
      set({ sim, highlighted: new Set() });
      if (!wasSim && sim.isSimulationMode) recordTelemetryEvent('sim_start');
    },

    togglePause: () => {
      set({ sim: engine.togglePause(get().sim) });
    },

    resetSimulation: () => {
      clearTimers();
      set({ sim: engine.resetAllStates(get().sim, get().circuit), highlighted: new Set() });
    },

    step: () => {
      applyStepResult(engine.stepSignal(get().sim, get().circuit, { ...engine.defaultEnvironment, propagationRoundMs: get().propagationRoundMs }));
    },

    tick: (dtMs) => {
      applyStepResult(engine.tick(get().sim, get().circuit, dtMs, { ...engine.defaultEnvironment, propagationRoundMs: get().propagationRoundMs }));
    },

    tapRow: (partId, rowId, isSend, channel) => {
      const { sim, circuit } = get();
      if (!sim.isSimulationMode) {
        get().toggleFocus(channel);
        return;
      }
      const trigger = isSend ? engine.triggerPartChannelSend : engine.triggerPartChannelReceive;
      const result = trigger(sim, circuit, partId, rowId, { ...engine.defaultEnvironment, propagationRoundMs: get().propagationRoundMs });
      applyStepResult(result);
      if (result.state !== sim || result.activatedPartIds.size > 0) recordTelemetryEvent('sim_trigger');
    },

    userTrigger: (partId) => {
      const { sim, circuit } = get();
      const result = engine.userTriggerPart(sim, circuit, partId, { ...engine.defaultEnvironment, propagationRoundMs: get().propagationRoundMs });
      applyStepResult(result);
      if (result.state !== sim || result.activatedPartIds.size > 0) recordTelemetryEvent('sim_trigger');
    },

    seekHistory: (index) => {
      set({ sim: engine.seekHistory(get().sim, index) });
    },

    stepHistory: (direction) => {
      const sim = get().sim;
      set({ sim: direction < 0 ? engine.stepBack(sim) : engine.stepForward(sim) });
    },
  };
});
