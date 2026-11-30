// 自動整列の比較用に、現行の形式の回路（fixtures/layout-cases.json）を新しい定義のパーツに直す。
import { ConnectType, type ConnectTypeId, createPart, isConnectTypeId, type Part } from '@/domain';
import { legacyCubeType } from '../legacyCubeType';
import { REMOVED_CONNECT_TYPES } from '../removedConnectTypes';

export interface LayoutConnect {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly channelNumber: string;
}

export interface LayoutPart {
  readonly id: string;
  readonly partName: string;
  readonly cubeType: string;
  readonly description: string;
  readonly connects: readonly LayoutConnect[];
}

export interface LayoutCase {
  readonly name: string;
  readonly parts: readonly LayoutPart[];
}

/** Dart の出力。positions は現行の戻り値の並び（連結成分の順）。 */
export interface DartLayout {
  readonly name: string;
  readonly positions: readonly (readonly [string, number, number])[];
}

export const orderKey = (index: number) => `k${String(index).padStart(6, '0')}`;

function layoutConnectType(type: string): ConnectTypeId {
  if (isConnectTypeId(type)) return type;
  // 自動整列で使うのは方向とチャンネル。廃止した受信行もフィクスチャの配線に残す。
  if (type === 'send') return ConnectType.sendActionInteract;
  if (REMOVED_CONNECT_TYPES.includes(type)) return ConnectType.show;
  throw new Error(`unknown connect type: ${type}`);
}

export function toParts(parts: readonly LayoutPart[]): Part[] {
  return parts.map((legacy, index) => {
    const cubeType = legacyCubeType(legacy.cubeType);
    return {
      ...createPart({ id: legacy.id, spaceId: 'layout', cubeType, order: orderKey(index), name: legacy.partName }),
      description: legacy.description,
      connects: Object.fromEntries(
        legacy.connects.map((c, i) => [
          c.id,
          { type: layoutConnectType(c.type), channel: Number(c.channelNumber), label: c.label, order: orderKey(i) },
        ]),
      ),
    };
  });
}
