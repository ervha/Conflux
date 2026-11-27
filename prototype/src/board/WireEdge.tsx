// 配線1本。React Flow が渡す端子の座標は使わず、ノードの現在位置から左右と形を決める。
import { useInternalNode, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import { channelColor } from './channelColors.ts';
import { useBoard, type WireFlowEdge } from './store.ts';
import { wireGeometry, wirePath } from './wiring.ts';

function WireEdgeComponent({ source, target, data }: EdgeProps<WireFlowEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const sender = useBoard((s) => s.circuit.partById.get(source));
  const receiver = useBoard((s) => s.circuit.partById.get(target));
  const orthogonal = useBoard((s) => s.orthogonal);
  const emphasis = useBoard((s) =>
    s.focusedChannel === null ? 'normal' : s.focusedChannel === data?.channel ? 'focused' : 'dimmed',
  );
  if (!sourceNode || !targetNode || !sender || !receiver || !data) return null;

  const geometry = wireGeometry(
    sender,
    sourceNode.internals.positionAbsolute,
    data.sendIndex,
    receiver,
    targetNode.internals.positionAbsolute,
    data.recvIndex,
  );
  const color = channelColor(data.channel);
  const opacity = { normal: 0.88, focused: 1, dimmed: 0.12 }[emphasis];
  const width = { normal: 2.8, focused: 3.8, dimmed: 1.2 }[emphasis];
  const radius = { normal: 4, focused: 5, dimmed: 2.5 }[emphasis];

  return (
    <g className="wire" data-kind={geometry.kind} opacity={opacity}>
      <path
        d={wirePath(geometry, orthogonal)}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={geometry.from.x} cy={geometry.from.y} r={radius} fill={color} />
      <circle cx={geometry.to.x} cy={geometry.to.y} r={radius} fill={color} />
    </g>
  );
}

export const WireEdge = memo(WireEdgeComponent);
