import { type ConnectTypeId, createPart, type CubeTypeId, type Part } from '@/domain';

/** [種別, チャンネル, メモ] の並びから、並び順どおりのパーツを作る。名前は ID と同じ。 */
export function p(
  id: string,
  rows: readonly (readonly [ConnectTypeId, number, string?])[],
  extra: { cubeType?: CubeTypeId } & Record<string, unknown> = {},
): Part {
  const { cubeType = 'common_other', ...rest } = extra;
  return {
    ...createPart({ id, spaceId: 's', order: id, name: id, cubeType }),
    ...rest,
    connects: Object.fromEntries(
      rows.map(([type, channel, label = ''], i) => [`${id}r${i}`, { type, channel, label, order: `k${i}` }]),
    ),
  } as Part;
}
