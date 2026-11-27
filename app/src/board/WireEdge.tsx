// 配線 1 本（P06）。
// React Flow が渡す端子の座標は使わず、両ノードの現在位置と固定寸法から端子の左右と形を決める。
import { useInternalNode, useViewportStore, type EdgeProps, type ViewportStore } from '@xyflow/react';
import { memo } from 'react';
import { wireGeometry, wirePath } from '@/layout';
import { useBoardStore } from '@/stores/useBoardStore';
import { channelColor } from './channelColors';
import { LOD_ZOOM_THRESHOLD, type WireFlowEdge } from './types';

const selectSimplified = (s: ViewportStore) => s.transform[2] < LOD_ZOOM_THRESHOLD;

function WireEdgeComponent({ id, source, target, data }: EdgeProps<WireFlowEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const simplified = useViewportStore(selectSimplified);
  const sender = useBoardStore((s) => s.circuit.partById.get(source));
  const receiver = useBoardStore((s) => s.circuit.partById.get(target));
  const orthogonal = useBoardStore((s) => s.orthogonal);
  const emphasis = useBoardStore((s) =>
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
  const width = { normal: 2.6, focused: 3.6, dimmed: 1.2 }[emphasis];
  const radius = { normal: 3.8, focused: 4.8, dimmed: 2.2 }[emphasis];

  return (
    <g data-wire-id={id} data-kind={geometry.kind} opacity={opacity}>
      <path
        d={wirePath(geometry, orthogonal)}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {!simplified && (
        <>
          <circle cx={geometry.from.x} cy={geometry.from.y} r={radius} fill={color} />
          <circle cx={geometry.to.x} cy={geometry.to.y} r={radius} fill={color} />
        </>
      )}
    </g>
  );
}

export const WireEdge = memo(WireEdgeComponent);
