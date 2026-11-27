import {
  type ConnectRows,
  type ConnectTypeId,
  type CubeTypeId,
  createPart,
  type NewPartInit,
  type PartOf,
} from '@/domain';

/** [種別, チャンネル] の並びから、並び順どおりのコネクト行のマップを作る。行 ID は '1' から振る。 */
export function rows(...items: (readonly [ConnectTypeId, number])[]): ConnectRows {
  return Object.fromEntries(
    items.map(([type, channel], i) => [String(i + 1), { type, channel, label: '', order: `a${i}` }]),
  );
}

export function part<C extends CubeTypeId>(
  cubeType: C,
  overrides: Partial<PartOf<C>> = {},
  init: Partial<NewPartInit<C>> = {},
): PartOf<C> {
  return {
    ...createPart({ id: 'p1', spaceId: 's1', order: 'a0', name: 'パーツ', cubeType, ...init }),
    ...overrides,
  };
}
