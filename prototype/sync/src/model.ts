// 試作B用の最小モデル。現行の PartItem（lib/models/part_item.dart）の項目を、
// 同期の粒度を変えられる形にしたもの。項目の数と型は、文書サイズが現行に近くなるようにそろえている。

export interface ConnectRow {
  type: string;
  label: string;
  channel: number;
  /** 端子の並び順。配列ではなくマップにするので、順序は値で持つ。 */
  order: number;
}

export interface Part {
  id: string;
  /** パーツの並び順。シミュレーションの結果に影響する（棚卸し 3 章）。同じ値は id で順序を決める。 */
  order: number;
  name: string;
  cubeType: string;
  /** 現行はカンマ区切りの文字列。追加どうしが両方残るようにマップにする。 */
  tags: Record<string, true>;
  description: string;
  delaySeconds: number;
  targetCount: number;
  timerSeconds: number;
  timerSendSeconds: number;
  textEffect: string;
  soundEffect: string;
  teleportNum: number;
  mineDirection: string;
  mineReturnTime: number;
  mineDistance: number;
  actionType: string;
  isVisible: boolean;
  isTouchable: boolean;
  isAccessible: boolean;
  initialDisabled: boolean;
  x: number;
  y: number;
  connects: Record<string, ConnectRow>;
}

export interface SpaceState {
  name: string;
  parts: Map<string, Part>;
  /** キーはチャンネル番号の文字列。 */
  memos: Record<string, string>;
}

export function emptyState(name = 'スペース1'): SpaceState {
  return { name, parts: new Map(), memos: {} };
}

export function orderedParts(state: SpaceState): Part[] {
  return [...state.parts.values()].sort(
    (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export function orderedConnects(part: Part): [string, ConnectRow][] {
  return Object.entries(part.connects).sort(
    ([ai, a], [bi, b]) => a.order - b.order || (ai < bi ? -1 : ai > bi ? 1 : 0),
  );
}

export function cloneState(state: SpaceState): SpaceState {
  return {
    name: state.name,
    parts: new Map([...state.parts].map(([id, p]) => [id, structuredClone(p)])),
    memos: { ...state.memos },
  };
}

/** キー順に依存しない比較用の文字列。 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function canonicalState(state: SpaceState): string {
  return canonical({ name: state.name, parts: orderedParts(state), memos: state.memos });
}

/** 現行の PartItem.toJson() と同じ形（現行の1文書方式の再現に使う）。 */
export function toLegacyJson(part: Part, space: string): Record<string, unknown> {
  const { order: _order, name, tags, connects: _connects, ...rest } = part;
  return {
    ...rest,
    space,
    partName: name,
    tag: Object.keys(tags).sort().join(','),
    connects: orderedConnects(part).map(([id, row]) => ({
      id,
      type: row.type,
      label: row.label,
      channelNumber: String(row.channel).padStart(3, '0'),
    })),
  };
}

export function fromLegacyJson(json: Record<string, unknown>, index: number): Part {
  const { space: _space, partName, tag, connects, ...rest } = json as Record<string, any>;
  return {
    ...(rest as Omit<Part, 'order' | 'name' | 'tags' | 'connects'>),
    order: (index + 1) * 1000,
    name: partName,
    tags: Object.fromEntries(
      String(tag ?? '')
        .split(',')
        .filter(Boolean)
        .map((t) => [t, true as const]),
    ),
    connects: Object.fromEntries(
      (connects as any[]).map((c, i) => [
        c.id,
        { type: c.type, label: c.label, channel: Number(c.channelNumber), order: (i + 1) * 1000 },
      ]),
    ),
  };
}
