// 自動整列の比較用に、現行の形式の回路（fixtures/layout-cases.json）を新しい定義のパーツに直す。
import { CUBE_TYPE_IDS, CUBE_TYPES, type ConnectTypeId, createPart, type Part } from '@/domain';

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

const cubeIdByLabel = new Map(CUBE_TYPE_IDS.map((id) => [CUBE_TYPES[id].label, id]));
export const orderKey = (index: number) => `k${String(index).padStart(6, '0')}`;

export function toParts(parts: readonly LayoutPart[]): Part[] {
  return parts.map((legacy, index) => {
    const cubeType = cubeIdByLabel.get(legacy.cubeType);
    if (!cubeType) throw new Error(`unknown cube type: ${legacy.cubeType}`);
    return {
      ...createPart({ id: legacy.id, spaceId: 'layout', cubeType, order: orderKey(index), name: legacy.partName }),
      description: legacy.description,
      connects: Object.fromEntries(
        legacy.connects.map((c, i) => [
          c.id,
          { type: c.type as ConnectTypeId, channel: Number(c.channelNumber), label: c.label, order: orderKey(i) },
        ]),
      ),
    };
  });
}
