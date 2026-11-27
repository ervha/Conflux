import { useEffect, useState } from 'react';
import { generateBoard, type BoardKind } from './bench/generateBoard.ts';
import { Board } from './board/Board.tsx';
import { useBoard } from './board/store.ts';
import { demoBoard } from './demoBoard.ts';

const BOARDS = ['demo', ...(['sparse', 'dense', 'fanout'] as const).flatMap((k) => [100, 300, 1000].map((n) => `${k}-${n}`))];

function useTicker() {
  const running = useBoard((s) => s.sim.isSimulationMode && !s.sim.isPaused);
  const speed = useBoard((s) => s.speed);
  useEffect(() => {
    if (!running) return;
    const interval = Math.min(1000, Math.max(20, Math.round(100 / speed)));
    const timer = setInterval(() => useBoard.getState().tick(), interval);
    return () => clearInterval(timer);
  }, [running, speed]);
}

export function App() {
  const [board, setBoard] = useState('demo');
  const [cull, setCull] = useState(false);
  const sim = useBoard((s) => s.sim);
  const snapToGrid = useBoard((s) => s.snapToGrid);
  const orthogonal = useBoard((s) => s.orthogonal);
  const speed = useBoard((s) => s.speed);
  const focused = useBoard((s) => s.focusedChannel);
  const edgeCount = useBoard((s) => s.edges.length);
  const partCount = useBoard((s) => s.nodes.length);
  const actions = useBoard.getState();
  useTicker();

  useEffect(() => {
    const [kind, count] = board.split('-');
    useBoard.getState().loadBoard(board === 'demo' ? demoBoard : generateBoard(kind as BoardKind, Number(count)));
  }, [board]);

  return (
    <div className="layout">
      <div className="toolbar">
        <select value={board} onChange={(e) => setBoard(e.target.value)}>
          {BOARDS.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <span>
          {partCount} パーツ / {edgeCount} 本
        </span>
        <button onClick={actions.toggleSimulation}>{sim.isSimulationMode ? '停止' : 'シミュレーション開始'}</button>
        <button disabled={!sim.isSimulationMode} onClick={actions.togglePause}>
          {sim.isPaused ? '再開' : '一時停止'}
        </button>
        <button onClick={actions.step}>1ステップ</button>
        <button onClick={() => actions.stepHistory(-1)}>履歴 ←</button>
        <button onClick={() => actions.stepHistory(1)}>履歴 →</button>
        <select value={speed} onChange={(e) => actions.set({ speed: Number(e.target.value) })}>
          {[0.5, 1, 2, 5].map((v) => (
            <option key={v} value={v}>
              {v}倍
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={snapToGrid} onChange={(e) => actions.set({ snapToGrid: e.target.checked })} />
          40px吸着
        </label>
        <label>
          <input type="checkbox" checked={orthogonal} onChange={(e) => actions.set({ orthogonal: e.target.checked })} />
          直角配線
        </label>
        <label>
          <input type="checkbox" checked={cull} onChange={(e) => setCull(e.target.checked)} />
          画面外を描かない
        </label>
        {focused !== null && <button onClick={() => actions.setFocus(null)}>CH {focused} の強調を解除</button>}
      </div>
      <div className="canvas">
        <Board key={board} cull={cull} />
      </div>
      <ul className="logs">
        {[...sim.logs].reverse().map((e, i) => (
          <li key={sim.logs.length - i}>
            CH {e.channelNumber}: {e.actionLabel}
          </li>
        ))}
      </ul>
    </div>
  );
}
