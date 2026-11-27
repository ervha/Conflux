// Dart との突き合わせ用に、試作A の形式（現行の PartItem に近い形）の回路を、
// 新しい定義（app/src/domain）のパーツへ直す。
//
// 回路と操作列は prototype/parity/generate-cases.ts が作り、
// 期待値は prototype/parity/export_dart_traces_test.dart が現行の Dart エンジンで書き出したもの。
import {
  CONNECT_TYPE_IDS,
  CUBE_TYPE_IDS,
  CUBE_TYPES,
  type ConnectRows,
  type ConnectTypeId,
  createPart,
  type CubeTypeId,
  type Part,
  partShapeSchema,
  SOUND_EFFECTS_A,
  SOUND_EFFECTS_B,
  TEXT_EFFECTS,
} from '@/domain';

export interface LegacyConnect {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly channelNumber: string;
}

export interface LegacyPart {
  readonly id: string;
  readonly partName: string;
  /** 日本語の表示名がそのまま値になっている。 */
  readonly cubeType: string;
  readonly tag: string;
  readonly description: string;
  readonly delaySeconds: number;
  readonly targetCount: number;
  readonly timerSeconds: number;
  readonly textEffect: string;
  readonly soundEffect: string;
  readonly isVisible: boolean;
  readonly isTouchable: boolean;
  readonly isAccessible: boolean;
  readonly initialDisabled: boolean;
  readonly x: number;
  readonly y: number;
  readonly connects: readonly LegacyConnect[];
}

export type LegacyOp =
  | { op: 'send' | 'receive'; part: string; connect: number }
  | { op: 'userTrigger'; part: string }
  | { op: 'step' | 'stepBack' | 'stepForward' | 'toggleMode' | 'togglePause' }
  | { op: 'seek'; index: number }
  | { op: 'sync'; parts: LegacyPart[] };

export interface LegacyCase {
  readonly name: string;
  readonly parts: readonly LegacyPart[];
  readonly ops: readonly LegacyOp[];
}

const cubeIdByLabel = new Map<string, CubeTypeId>(CUBE_TYPE_IDS.map((id) => [CUBE_TYPES[id].label, id]));
const connectIds: ReadonlySet<string> = new Set(CONNECT_TYPE_IDS);

function idByLabel<K extends string>(table: Readonly<Record<K, string>>, label: string): K | undefined {
  return (Object.keys(table) as K[]).find((k) => table[k] === label);
}

/** 並び順のキー。配列の位置をそのまま、文字列の比較で同じ順になる形にする。 */
export const orderKey = (index: number) => `k${String(index).padStart(6, '0')}`;

/** 現行の channelInt と同じ読み方（数値化できない値は 1、範囲外は 1〜999 に丸める）。 */
function legacyChannel(value: string): number {
  if (!/^\s*[+-]?\d+\s*$/.test(value)) return 1;
  return Math.min(999, Math.max(1, Number(value)));
}

/**
 * 現行の形式では、種別に合わない SE（サウンドキューブB の「正解」など）を持てた。
 * 新しいスキーマでは持てないため既定値に置き換え、置き換えたものを返す（期待値も同じく置き換える）。
 */
export interface Replacement {
  readonly partId: string;
  readonly from: string;
  readonly to: string;
}

export function toPart(legacy: LegacyPart, index: number, replacements: Replacement[] = []): Part {
  const cubeType = cubeIdByLabel.get(legacy.cubeType);
  if (!cubeType) throw new Error(`unknown cube type: ${legacy.cubeType}`);

  const connects: ConnectRows = {};
  legacy.connects.forEach((c, i) => {
    if (!connectIds.has(c.type)) throw new Error(`unknown connect type: ${c.type}`);
    if (c.id in connects) throw new Error(`duplicate connect id: ${legacy.id}/${c.id}`);
    connects[c.id] = {
      type: c.type as ConnectTypeId,
      channel: legacyChannel(c.channelNumber),
      label: c.label,
      order: orderKey(i),
    };
  });

  const base = createPart({ id: legacy.id, spaceId: 'parity', cubeType, order: orderKey(index), name: legacy.partName });
  const part: Record<string, unknown> = {
    ...base,
    description: legacy.description,
    isVisible: legacy.isVisible,
    isTouchable: legacy.isTouchable,
    isAccessible: legacy.isAccessible,
    initialDisabled: legacy.initialDisabled,
    x: legacy.x,
    y: legacy.y,
    connects,
  };
  if ('delaySeconds' in base) part.delaySeconds = legacy.delaySeconds;
  if ('targetCount' in base) part.targetCount = legacy.targetCount;
  if ('timerSeconds' in base) part.timerSeconds = legacy.timerSeconds;
  if ('textEffect' in base) {
    const id = idByLabel(TEXT_EFFECTS, legacy.textEffect);
    if (!id) throw new Error(`unknown text effect: ${legacy.textEffect}`);
    part.textEffect = id;
  }
  if ('soundEffect' in base) {
    const table = cubeType === 'sound_a' ? SOUND_EFFECTS_A : SOUND_EFFECTS_B;
    const id = idByLabel<string>(table, legacy.soundEffect);
    if (id) {
      part.soundEffect = id;
    } else {
      replacements.push({ partId: legacy.id, from: legacy.soundEffect, to: table[base.soundEffect as never] });
    }
  }

  // 形と入力範囲は新しいスキーマに合っていなければならない（規則の違反は許す。エンジンは違反したパーツも動かす）
  return partShapeSchema.parse(part);
}
