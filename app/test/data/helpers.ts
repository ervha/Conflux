import {
  ConnectType,
  CubeType,
  createPart,
  type ConnectRow,
  type CubeTypeId,
  type Part,
} from '@/domain';
import { keysBetween, type SpaceContent } from '@/data';

export function makeTestPart(
  index: number,
  options: {
    readonly spaceId?: string;
    readonly cubeType?: CubeTypeId;
    readonly order?: string;
    readonly name?: string;
    readonly channel?: number;
    readonly rowCount?: number;
  } = {},
): Part {
  const spaceId = options.spaceId ?? 'space-1';
  const cubeType = options.cubeType ?? CubeType.buttonOrSwitch;
  const order = options.order ?? keysBetween(null, null, index + 1)[index]!;
  const base = createPart({
    id: `part-${index}`,
    spaceId,
    cubeType,
    order,
    name: options.name ?? `仕掛け${index}`,
    x: 120 + index * 320,
    y: 120,
  });

  const rowCount = options.rowCount ?? 1;
  if (rowCount === 0) return base;

  const rowOrders = keysBetween(null, null, rowCount);
  const connects: Record<string, ConnectRow> = {};
  for (let r = 0; r < rowCount; r++) {
    const isSend = r === 0 && cubeType === CubeType.buttonOrSwitch;
    connects[`row-${index}-${r}`] = {
      type: isSend ? ConnectType.sendOn : ConnectType.receive,
      channel: (options.channel ?? (index % 10) + 1) + r,
      label: `行${r}`,
      order: rowOrders[r]!,
    };
  }
  return { ...base, connects };
}

export function makeTestBoard(count = 4, memoCount = 2, name = 'テストスペース', spaceId = 'space-1'): SpaceContent {
  const orders = keysBetween(null, null, count);
  const parts = new Map<string, Part>();
  for (let i = 0; i < count; i++) {
    const part = makeTestPart(i, { spaceId, order: orders[i]!, rowCount: 2 });
    parts.set(part.id, part);
  }
  const memos: Record<string, string> = {};
  for (let m = 1; m <= memoCount; m++) {
    memos[String(m)] = `メモ${m}`;
  }
  return { name, parts, memos };
}
