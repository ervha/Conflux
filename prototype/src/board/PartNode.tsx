// パーツ1つ分のカード。寸法は metrics.ts の固定値（配線の端点と一致させる）。
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo, type CSSProperties } from 'react';
import { CubeType, getShortLabel, isSendType } from '../engine/definitions.ts';
import { channelOf, formatChannel, type PartItem } from '../engine/model.ts';
import type { NodeState } from '../engine/state.ts';
import { channelColor } from './channelColors.ts';
import * as m from './metrics.ts';
import { useBoard, type PartFlowNode } from './store.ts';

function badges(part: PartItem, state: NodeState): string[] {
  const list: string[] = [];
  if (part.cubeType === CubeType.buttonOrSwitch) list.push(`状態: ${state.isPoweredOn ? 'ON' : 'OFF'}`);
  if (part.cubeType === CubeType.counter) list.push(`${state.currentCount}/${part.targetCount}`);
  if (part.cubeType === CubeType.timerA || part.cubeType === CubeType.timerB) {
    list.push(`タイマー: ${state.currentTimerSeconds}s${state.isTimerRunning ? '（動作中）' : ''}`);
  }
  if (part.cubeType === CubeType.delay) list.push(`${state.isDelayPending ? '遅延中' : '遅延'}: ${part.delaySeconds}s`);
  if (part.cubeType === CubeType.logicAnd) {
    list.push(`条件1: ${state.isLogicCondition1Met ? '済' : '未'}`, `条件2: ${state.isLogicCondition2Met ? '済' : '未'}`);
  }
  if (!state.isEnabled) list.push('送受信: 無効');
  if (!state.isVisible) list.push('表示: OFF');
  if (!state.isTouchable) list.push('接触: OFF');
  if (!state.isAccessible) list.push('アクセス: OFF');
  if (state.currentDisplayMessage !== '') list.push(state.currentDisplayMessage);
  return list;
}

const handleStyle = (x: number, y: number): CSSProperties => ({
  left: x,
  top: y,
  right: 'auto',
  transform: 'translate(-50%, -50%)',
});

function ConnectRow({ part, index }: { part: PartItem; index: number }) {
  const connect = part.connects[index]!;
  const channel = channelOf(connect);
  const send = isSendType(connect.type);
  const color = channelColor(channel);
  const unconnected = useBoard((s) => !(send ? s.usage.received : s.usage.sent).has(channel));
  const focused = useBoard((s) => s.focusedChannel === channel);
  const dot = (active: boolean) => (active ? (unconnected ? '#ef4444' : color) : '#d1d5db');
  const label = connect.label.trim();

  return (
    <div
      className="row"
      style={focused ? { borderColor: color, background: `color-mix(in srgb, ${color} 12%, white)` } : undefined}
      onClick={() => useBoard.getState().tapRow(part.id, index, send)}
    >
      <span className="dot" style={{ background: dot(!send) }} />
      <span className="chip" style={{ background: unconnected ? '#ef4444' : color }}>
        {send ? '↑' : '↓'} CH {formatChannel(channel)}
      </span>
      <span className="label">
        [{getShortLabel(connect.type)}] {label}
      </span>
      <span className="dot" style={{ background: dot(send) }} />
    </div>
  );
}

function PartNodeComponent({ id }: NodeProps<PartFlowNode>) {
  const part = useBoard((s) => s.circuit.partById.get(id));
  const state = useBoard((s) => s.sim.nodes.get(id));
  const highlighted = useBoard((s) => s.highlighted.has(id));
  const dimmed = useBoard((s) => {
    const focus = s.focusedChannel;
    return focus !== null && !s.circuit.partById.get(id)?.connects.some((c) => channelOf(c) === focus);
  });
  if (!part || !state) return null;

  const className = [
    'part',
    highlighted && 'highlighted',
    state.isPoweredOn && 'powered',
    !state.isEnabled && 'disabled',
    dimmed && 'dimmed',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={className} style={{ width: m.NODE_WIDTH, height: m.nodeHeight(part) }}>
      <div className="badges">
        {badges(part, state).map((text, i) => (
          <span key={i}>{text}</span>
        ))}
      </div>
      <div className="title">
        <span>{part.partName}</span>
        {/* 検証用。現行の盤面に、パーツ単位の操作（userTriggerPart）のボタンはない */}
        <button className="nodrag" onClick={() => useBoard.getState().userTrigger(id)}>
          操作
        </button>
      </div>
      <div className="bar" />
      <div className="sub">
        <span>タグ: {part.tag || 'なし'}</span>
        <span>{part.cubeType}</span>
      </div>
      {part.connects.map((connect, index) => (
        <ConnectRow key={connect.id} part={part} index={index} />
      ))}
      {part.description.trim() !== '' && <div className="desc">{part.description}</div>}

      {/* 各行の左右に1つずつ。送信行も受信行も、位置関係によって左右どちらからも線が出る */}
      {part.connects.map((connect, index) => (
        <span key={connect.id}>
          <Handle
            type="source"
            id={`L${index}`}
            position={Position.Left}
            style={handleStyle(m.LEFT_ANCHOR_X, m.anchorY(index))}
          />
          <Handle
            type="source"
            id={`R${index}`}
            position={Position.Right}
            style={handleStyle(m.RIGHT_ANCHOR_X, m.anchorY(index))}
          />
        </span>
      ))}
    </div>
  );
}

// ドラッグ中は位置の props だけが変わる。カードの中身は id が同じなら描き直さない
export const PartNode = memo(PartNodeComponent, (a, b) => a.id === b.id);
