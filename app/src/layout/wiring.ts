// 配線は保存せず、チャンネル番号から導出する（sim_canvas.dart の移植・評価ドキュメント P06）。
// ワイヤレス判定・自己ループ規則・端点計算・40px 吸着を 1 か所にまとめる。React に依存しない。
import { ConnectType, CubeType, isSendType, sortConnectRows, type OrderedConnectRow, type Part } from '@/domain';
import { compileCircuit, rowsOf, type Circuit } from '@/engine';
import { NODE } from '@/theme/dimensions';
import { anchorY, LEFT_ANCHOR_X, nodeHeight, RIGHT_ANCHOR_X, type Point } from './nodeMetrics';

export const WIRELESS_RECEIVER_THRESHOLD = 4;
export const GRID_SIZE = 40;

export interface Wire {
  readonly id: string;
  readonly channel: number;
  readonly sourceId: string;
  readonly sendRowId: string;
  readonly sendIndex: number;
  readonly targetId: string;
  readonly recvRowId: string;
  readonly recvIndex: number;
}

export interface ChannelUsage {
  readonly sent: ReadonlySet<number>;
  readonly received: ReadonlySet<number>;
}

/** リセット系の受信行か（種別またはラベルで判定、自動整列と共用）。 */
export function isResetReceiveRow(row: Pick<OrderedConnectRow, 'type' | 'label'>): boolean {
  return (
    row.type === ConnectType.resetReceived ||
    row.type === ConnectType.timerReset ||
    row.type === ConnectType.resetCount ||
    row.type.includes('reset') ||
    row.label.includes('リセット')
  );
}

/** 受信行が 4 つ以上、またはリセット系の受信があるチャンネルを返す。 */
export function wirelessChannelsFromCircuit(circuit: Circuit): Set<number> {
  const result = new Set<number>();
  for (const [ch, endpoints] of circuit.receiversByChannel) {
    if (endpoints.length >= WIRELESS_RECEIVER_THRESHOLD || endpoints.some((e) => isResetReceiveRow(e.row))) {
      result.add(ch);
    }
  }
  return result;
}

/** 受信行が 4 つ以上、またはリセット系の受信があるチャンネル（普段は線を描かない）。 */
export function wirelessChannels(parts: readonly Part[]): Set<number> {
  return wirelessChannelsFromCircuit(compileCircuit(parts));
}

/** 描く配線の一覧を導出する。座標に依存しないため、ドラッグでは作り直さない。 */
export function deriveWires(parts: readonly Part[], focusedChannel: number | null = null): Wire[] {
  const circuit = compileCircuit(parts);
  const wireless = wirelessChannelsFromCircuit(circuit);
  const recvIndexMap = new Map<string, Map<string, number>>();
  for (const part of circuit.parts) {
    const map = new Map<string, number>();
    rowsOf(circuit, part.id).forEach((row, index) => map.set(row.id, index));
    recvIndexMap.set(part.id, map);
  }

  const wires: Wire[] = [];
  for (const sender of circuit.parts) {
    const senderRows = rowsOf(circuit, sender.id);
    senderRows.forEach((sendRow, sendIndex) => {
      if (!isSendType(sendRow.type)) return;
      const channel = sendRow.channel;
      if (wireless.has(channel) && focusedChannel !== channel) return;

      for (const r of circuit.receiversByChannel.get(channel) ?? []) {
        // 評価ドキュメント P06・5.1 #7: 自己ループの線は、エンジンが自己受信を届ける「共通/その他」だけに描く。
        if (r.part.id === sender.id && sender.cubeType !== CubeType.commonOther) continue;
        const recvIndex = recvIndexMap.get(r.part.id)?.get(r.row.id);
        if (recvIndex === undefined) continue;
        wires.push({
          id: `${sender.id}:${sendRow.id}>${r.part.id}:${r.row.id}`,
          channel,
          sourceId: sender.id,
          sendRowId: sendRow.id,
          sendIndex,
          targetId: r.part.id,
          recvRowId: r.row.id,
          recvIndex,
        });
      }
    });
  }
  return wires;
}

export const WIRE_HANDLE_ID = 'wire';

/** 将来 J8（ドラッグ接続）を有効化する際に各コネクト行へ割り当てるハンドル ID。 */
export function rowHandleId(side: Side, rowId: string): string {
  return `row:${side}:${rowId}`;
}

export function parseRowHandleId(
  handleId: string | null | undefined,
): { readonly side: Side; readonly rowId: string } | null {
  if (!handleId || !handleId.startsWith('row:')) return null;
  const secondColon = handleId.indexOf(':', 4);
  if (secondColon <= 4) return null;
  const side = handleId.slice(4, secondColon);
  if (side !== 'left' && side !== 'right') return null;
  const rowId = handleId.slice(secondColon + 1);
  if (rowId === '') return null;
  return { side, rowId };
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

/** 2 つのノードの位置関係から、端子の左右と線の種類を決める。 */
export function wireGeometry(
  sender: Pick<Part, 'id' | 'connects' | 'description'>,
  senderPos: Point,
  sendIndex: number,
  receiver: Pick<Part, 'id' | 'connects' | 'description'>,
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
  if (dx >= NODE.width * 0.8) return make('across', 'right', 'left');
  if (dx <= -NODE.width * 0.8) return make('across', 'left', 'right');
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
export function channelUsage(parts: readonly Part[]): ChannelUsage {
  const sent = new Set<number>();
  const received = new Set<number>();
  for (const part of parts) {
    for (const c of sortConnectRows(part.connects)) {
      (isSendType(c.type) ? sent : received).add(c.channel);
    }
  }
  return { sent, received };
}
