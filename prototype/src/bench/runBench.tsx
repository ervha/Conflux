// ブラウザ内の計測。bench/browser-bench.mjs が ?bench=1 で開き、window.__bench の結果を読む。
import { NodeChangeset, type ReactFlowInstance } from '@xyflow/react';
import { flushSync } from 'react-dom';
import type { Root } from 'react-dom/client';
import { Board } from '../board/Board.tsx';
import { useBoard, type PartFlowNode, type WireFlowEdge } from '../board/store.ts';
import * as engine from '../engine/engine.ts';
import { generateBoard, type BoardKind } from './generateBoard.ts';

declare global {
  interface Window {
    __bench?: Promise<unknown>;
  }
}

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

/** 次の描画が終わった直後まで待つ（rAF の中から積んだタスクは、その描画の後に走る）。 */
const afterPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(null);
    });
  });

const count = (selector: string) => document.querySelectorAll(selector).length;

/** 描画すべきノードとエッジがそろって画面に出た時刻を返す。 */
async function waitForBoard(expected: { nodes: number; edges: number } | null): Promise<number> {
  let previous = '';
  let stable = 0;
  let readyAt = 0;
  for (;;) {
    await nextFrame();
    const nodes = [...document.querySelectorAll<HTMLElement>('.react-flow__node')];
    const edges = count('.react-flow__edge .wire');
    const measured = nodes.length > 0 && nodes.every((n) => n.style.visibility !== 'hidden');
    if (expected) {
      if (measured && nodes.length === expected.nodes && edges === expected.edges) {
        await afterPaint();
        return performance.now();
      }
    } else {
      // 画面外を描かない場合は件数が事前に分からないので、5フレーム同じなら完了とみなす。
      // 確認のための待ち時間は含めず、同じ内容の次のフレームが始まった時刻（直前の描画の後）を返す
      const signature = `${nodes.length}/${edges}`;
      stable = measured && signature === previous ? stable + 1 : 0;
      previous = signature;
      if (stable === 1) readyAt = performance.now();
      if (stable >= 5) return readyAt;
    }
  }
}

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
};

async function measurePropagation(partId: string, connectIndex: number, repeat: number) {
  const engineOnly: number[] = [];
  const committed: number[] = [];
  const painted: number[] = [];
  let events = 0;
  let changedNodes = 0;
  let truncated = false;

  for (let i = 0; i < repeat; i++) {
    // 毎回、同じ初期状態から測る
    flushSync(() => useBoard.setState({ sim: engine.resetAllStates(useBoard.getState().sim, useBoard.getState().circuit) }));
    await afterPaint();
    const { sim, circuit } = useBoard.getState();

    // エンジンだけ（状態は反映しない。入力は書き換わらないので、同じ入力で2回呼べる）
    let t = performance.now();
    const result = engine.triggerPartChannelSend(sim, circuit, partId, connectIndex);
    engineOnly.push(performance.now() - t);
    events = result.events.length;
    changedNodes = [...result.state.nodes].filter(([id, n]) => sim.nodes.get(id) !== n).length;
    truncated = result.events.some((e) => e.actionLabel.includes('打ち切り'));

    await afterPaint();
    await nextFrame();
    // 画面と同じ経路（エンジン → ストア更新 → React の反映 → 描画）
    t = performance.now();
    flushSync(() => useBoard.getState().tapRow(partId, connectIndex, true));
    committed.push(performance.now() - t);
    await afterPaint();
    painted.push(performance.now() - t);
    // 強調表示を消すタイマー（350ms）が次の回に重ならないようにする
    await new Promise((resolve) => setTimeout(resolve, 450));
  }

  return {
    events,
    changedNodes,
    truncated,
    engineMs: quantile(engineOnly, 0.5),
    commitMs: quantile(committed, 0.5),
    paintMs: quantile(painted, 0.5),
  };
}

async function measureFrames(frames: number, update: (i: number) => void) {
  await afterPaint();
  const intervals: number[] = [];
  let previous = await nextFrame();
  for (let i = 0; i < frames; i++) {
    update(i);
    const now = await nextFrame();
    intervals.push(now - previous);
    previous = now;
  }
  return { medianMs: quantile(intervals, 0.5), p95Ms: quantile(intervals, 0.95) };
}

async function run(root: Root, params: URLSearchParams) {
  const kind = (params.get('kind') ?? 'sparse') as BoardKind;
  const size = Number(params.get('n') ?? 100);
  const cull = params.get('cull') === '1';
  const parts = generateBoard(kind, size);

  const style = document.createElement('style');
  style.textContent = '#root { width: 100vw; height: 100vh; }';
  document.head.append(style);
  await afterPaint();

  const start = performance.now();
  useBoard.getState().loadBoard(parts);
  const derivedMs = performance.now() - start;
  const edgeCount = useBoard.getState().edges.length;
  let flow: ReactFlowInstance<PartFlowNode, WireFlowEdge> | undefined;
  root.render(
    <Board cull={cull} viewport={cull ? { x: 0, y: 0, zoom: 1 } : undefined} onInit={(instance) => (flow = instance)} />,
  );
  const firstRenderMs = (await waitForBoard(cull ? null : { nodes: size, edges: edgeCount })) - start;

  const result: Record<string, unknown> = {
    kind,
    size,
    cull,
    edgeCount,
    renderedNodes: count('.react-flow__node'),
    renderedEdges: count('.react-flow__edge .wire'),
    domElements: count('*'),
    deriveMs: derivedMs,
    firstRenderMs,
  };

  if (params.get('interact') === '1') {
    flushSync(() => useBoard.getState().toggleSimulation());
    useBoard.getState().togglePause();
    await new Promise((resolve) => setTimeout(resolve, 300));
    // 先頭のパーツの送信行。dense と fanout は受信行がないので 0 番、sparse も同じ
    result.propagation = await measurePropagation(parts[0]!.id, 0, 7);
    // 受信が少ない小さな伝播: 末尾側の送信行を1つ選ぶ
    const small = [...parts].reverse().find((p) => p.connects.some((c) => c.type.startsWith('send')));
    if (small && kind === 'sparse') {
      result.smallPropagation = await measurePropagation(
        small.id,
        small.connects.findIndex((c) => c.type.startsWith('send')),
        7,
      );
    }
    flushSync(() => useBoard.getState().toggleSimulation());

    const target = useBoard.getState().nodes[0]!;
    result.drag = await measureFrames(60, (i) =>
      useBoard.getState().onNodesChange(
        new NodeChangeset([
          {
            id: target.id,
            type: 'position',
            position: { x: target.position.x + i * 8, y: target.position.y + i * 3 },
            dragging: true,
          },
        ]),
      ),
    );

    // パン（60フレーム）とズーム（60フレーム）。開いたときの表示位置を起点にする
    const origin = flow!.getViewport();
    result.pan = await measureFrames(60, (i) => void flow!.setViewport({ ...origin, x: origin.x - i * 10 }));
    result.zoom = await measureFrames(60, (i) => {
      const zoom = origin.zoom * (1 + 0.5 * Math.sin((i / 60) * Math.PI));
      void flow!.setViewport({ ...origin, zoom });
    });
  }

  const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  result.usedHeapMB = memory ? Math.round(memory.usedJSHeapSize / 1048576) : null;
  return result;
}

export function runBench(root: Root, params: URLSearchParams) {
  window.__bench = run(root, params);
}
