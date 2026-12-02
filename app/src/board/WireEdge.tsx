// 配線 1 本（P06）。
// React Flow が渡す端子の座標は使わず、両ノードの現在位置と固定寸法から端子の左右と形を決める。
import { useInternalNode, useViewportStore, type EdgeProps, type ViewportStore } from '@xyflow/react';
import { memo, useContext, useLayoutEffect, useRef } from 'react';
import { wireGeometry, wirePath } from '@/layout';
import { useBoardStore } from '@/stores/useBoardStore';
import { BoardEmphasisContext } from './boardEmphasis';
import { channelColor } from './channelColors';
import { LOD_ZOOM_THRESHOLD, type WireFlowEdge } from './types';
import { deliveriesByWire } from './wireDeliveries';

const selectSimplified = (s: ViewportStore) => s.transform[2] < LOD_ZOOM_THRESHOLD;

function WireEdgeComponent({ id, source, target, data }: EdgeProps<WireFlowEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const simplified = useViewportStore(selectSimplified);
  const sender = useBoardStore((s) => s.circuit.partById.get(source));
  const receiver = useBoardStore((s) => s.circuit.partById.get(target));
  const orthogonal = useBoardStore((s) => s.orthogonal);
  const focusedChannel = useBoardStore((s) => s.focusedChannel);
  const partEmphasis = useContext(BoardEmphasisContext);

  const deliveries = useBoardStore((s) => deliveriesByWire(s.sim.deliveries).get(id));
  const propagationRoundMs = useBoardStore((s) => s.propagationRoundMs);
  const timeMs = useBoardStore((s) => deliveries ? s.sim.timeMs : 0);
  const pathRef = useRef<SVGPathElement>(null);
  const orbsRef = useRef<SVGGElement>(null);

  const geometry = sourceNode && targetNode && sender && receiver && data
    ? wireGeometry(
        sender,
        sourceNode.internals.positionAbsolute,
        data.sendIndex,
        receiver,
        targetNode.internals.positionAbsolute,
        data.recvIndex,
      )
    : null;
  const path = geometry && wirePath(geometry, orthogonal);

  useLayoutEffect(() => {
    const line = pathRef.current;
    const orbs = orbsRef.current;
    if (!line || !orbs || !deliveries) return;
    const length = line.getTotalLength();
    deliveries.forEach(({ arrivesAtMs }, index) => {
      const progress = 1 - (arrivesAtMs - timeMs) / propagationRoundMs;
      const { x, y } = line.getPointAtLength(length * progress);
      const orb = orbs.children.item(index);
      orb?.setAttribute('cx', String(x));
      orb?.setAttribute('cy', String(y));
    });
  }, [deliveries, path, timeMs, propagationRoundMs]);

  if (!geometry || !path || !data) return null;

  const focused = focusedChannel === null ? partEmphasis?.wireIds.has(id) : focusedChannel === data.channel;
  const emphasis = focused === undefined ? 'normal' : focused ? 'focused' : 'dimmed';
  const channel = channelColor(data.channel);
  const color = emphasis === 'dimmed' ? `color-mix(in srgb, ${channel} 65%, var(--foreground))` : channel;
  const opacity = { normal: 0.88, focused: 1, dimmed: 0.65 }[emphasis];
  const width = { normal: 2.6, focused: 3.6, dimmed: 2.2 }[emphasis];
  const radius = { normal: 3.8, focused: 4.8, dimmed: 3.2 }[emphasis];

  return (
    <g data-wire-id={id} data-kind={geometry.kind} opacity={opacity}>
      <path
        ref={pathRef}
        d={path}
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
      {deliveries && (
        <g ref={orbsRef} aria-hidden="true" pointerEvents="none">
          {deliveries.map((delivery) => (
            <circle key={delivery.id} r={5} fill="var(--background)" stroke={channel} strokeWidth={2} />
          ))}
        </g>
      )}
    </g>
  );
}

export const WireEdge = memo(WireEdgeComponent);
