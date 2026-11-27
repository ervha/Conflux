// 配線は保存せず、チャンネル番号から導出する（sim_canvas.dart の _ConnectLinesPainter の移植）。
// React に依存しない。
import { ConnectType, isSendType } from '../engine/definitions.ts';
import { channelOf, type PartItem } from '../engine/model.ts';
import { compileCircuit } from '../engine/circuit.ts';
import { anchorY, LEFT_ANCHOR_X, NODE_WIDTH, nodeHeight, RIGHT_ANCHOR_X } from './metrics.ts';

export const WIRELESS_RECEIVER_THRESHOLD = 4;
export const GRID_SIZE = 40;

export interface Wire {
  readonly id: string;
  readonly channel: number;
  readonly sourceId: string;
  readonly sendIndex: number;
  readonly targetId: string;
  readonly recvIndex: number;
}

/** 受信行が4つ以上、またはリセット系の受信があるチャンネル（普段は線を描かない）。 */
export function wirelessChannels(parts: readonly PartItem[]): Set<number> {
  const counts = new Map<number, number>();
  const result = new Set<number>();
  for (const part of parts) {
    for (const c of part.connects) {
      if (isSendType(c.type)) continue;
      const ch = channelOf(c);
      counts.set(ch, (counts.get(ch) ?? 0) + 1);
      if (
        c.type === ConnectType.resetReceived ||
        c.type === ConnectType.timerReset ||
        c.type === ConnectType.resetCount ||
        c.type.includes('reset') ||
        c.label.includes('リセット')
      ) {
        result.add(ch);
      }
    }
  }
  for (const [ch, count] of counts) if (count >= WIRELESS_RECEIVER_THRESHOLD) result.add(ch);
  return result;
}

/** 描く配線の一覧。座標に依存しないので、ドラッグでは作り直さない。 */
export function deriveWires(parts: readonly PartItem[], focusedChannel: number | null = null): Wire[] {
  const wireless = wirelessChannels(parts);
  const { receiversByChannel } = compileCircuit(parts);
  const wires: Wire[] = [];
  for (const sender of parts) {
    sender.connects.forEach((conn, sendIndex) => {
      if (!isSendType(conn.type)) return;
      const channel = channelOf(conn);
      if (wireless.has(channel) && focusedChannel !== channel) return;
      // 描画は、エンジンと違い、どのキューブでも自己ループを描く（現行どおり）
      for (const r of receiversByChannel.get(channel) ?? []) {
        wires.push({
          id: `${sender.id}:${sendIndex}>${r.part.id}:${r.connectIndex}`,
          channel,
          sourceId: sender.id,
          sendIndex,
          targetId: r.part.id,
          recvIndex: r.connectIndex,
        });
      }
    });
  }
  return wires;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}
export type Side = 'left' | 'right';
export type WireKind = 'selfLoop' | 'sameSide' | 'across';

export interface WireGeometry {
  readonly kind: WireKind;
  readonly sourceSide: Side;
  readonly targetSide: Side;
  readonly from: Point;
  readonly to: Point;
}

const anchor = (origin: Point, side: Side, connectIndex: number): Point => ({
  x: origin.x + (side === 'left' ? LEFT_ANCHOR_X : RIGHT_ANCHOR_X),
  y: origin.y + anchorY(connectIndex),
});

/** 2つのノードの位置関係から、端子の左右と線の種類を決める。 */
export function wireGeometry(
  sender: PartItem,
  senderPos: Point,
  sendIndex: number,
  receiver: PartItem,
  receiverPos: Point,
  recvIndex: number,
): WireGeometry {
  const make = (kind: WireKind, sourceSide: Side, targetSide: Side): WireGeometry => ({
    kind,
    sourceSide,
    targetSide,
    from: anchor(senderPos, sourceSide, sendIndex),
    to: anchor(receiverPos, targetSide, recvIndex),
  });
  if (sender.id === receiver.id) return make('selfLoop', 'right', 'right');

  const dx = receiverPos.x - senderPos.x;
  if (dx >= NODE_WIDTH * 0.8) return make('across', 'right', 'left');
  if (dx <= -NODE_WIDTH * 0.8) return make('across', 'left', 'right');
  const receiverBelow = receiverPos.y + nodeHeight(receiver) / 2 >= senderPos.y + nodeHeight(sender) / 2;
  return receiverBelow ? make('sameSide', 'right', 'right') : make('sameSide', 'left', 'left');
}

export function wirePath(g: WireGeometry, orthogonal: boolean): string {
  const { from: a, to: b } = g;
  const start = `M ${a.x} ${a.y}`;
  const cubic = (c1x: number, c1y: number, c2x: number, c2y: number) =>
    `${start} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}`;

  if (g.kind === 'selfLoop') return cubic(a.x + 45, a.y - 25, b.x + 45, b.y + 25);
  if (orthogonal) {
    const midX = (a.x + b.x) / 2;
    return `${start} L ${midX} ${a.y} L ${midX} ${b.y} L ${b.x} ${b.y}`;
  }
  if (g.kind === 'sameSide') {
    const offset = g.sourceSide === 'right' ? 60 : -60;
    return cubic(a.x + offset, a.y, b.x + offset, b.y);
  }
  const bend = Math.max(Math.abs(b.x - a.x) * 0.5, 40);
  const direction = a.x <= b.x ? 1 : -1;
  return cubic(a.x + bend * direction, a.y, b.x - bend * direction, b.y);
}

/** Dart の round() と同じく .5 は 0 から遠い方へ丸める（Math.round は負の値で結果が違う）。 */
export function snapCoordinate(value: number, grid = GRID_SIZE): number {
  const q = value / grid;
  const rounded = Math.sign(q) * Math.round(Math.abs(q));
  return rounded * grid + 0;
}

/** 送信行・受信行があるチャンネル。未接続の端子の表示に使う。 */
export function channelUsage(parts: readonly PartItem[]): { sent: Set<number>; received: Set<number> } {
  const sent = new Set<number>();
  const received = new Set<number>();
  for (const part of parts) {
    for (const c of part.connects) (isSendType(c.type) ? sent : received).add(channelOf(c));
  }
  return { sent, received };
}
