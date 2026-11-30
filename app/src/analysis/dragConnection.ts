import {
  CUBE_TYPES,
  getReceiveOptions,
  getSendOptions,
  isSendType,
  isSwitchCube,
  type ConnectTypeId,
  type Part,
} from '@/domain';
import { allocateFreeChannels, InsufficientFreeChannelsError } from './channels';

export interface DragConnectionRequest {
  readonly sourcePartId: string;
  readonly sourceRowId: string | null;
  readonly targetPartId: string;
  /** ドロップ先の端子情報。接続の判定にはパーツ ID を使う。 */
  readonly targetRowId?: string | null;
}

type ConnectionSource =
  | { readonly kind: 'existing'; readonly type: ConnectTypeId }
  | { readonly kind: 'new'; readonly types: readonly ConnectTypeId[] };

export type DragConnectionPlan =
  | {
      readonly kind: 'ready';
      readonly channel: number;
      readonly source: ConnectionSource;
      readonly targetTypes: readonly ConnectTypeId[];
    }
  | { readonly kind: 'self-connection' }
  | { readonly kind: 'missing-endpoint' }
  | { readonly kind: 'no-send-types' }
  | { readonly kind: 'no-receive-types' }
  | { readonly kind: 'insufficient-free-channels' };

function availableTypes(part: Part, send: boolean): ConnectTypeId[] {
  const rows = Object.values(part.connects);
  if (send && rows.filter((row) => isSendType(row.type)).length >= CUBE_TYPES[part.cubeType].maxSend) {
    return [];
  }
  const options = send ? getSendOptions(part.cubeType) : getReceiveOptions(part.cubeType);
  if (send && !isSwitchCube(part.cubeType)) return options;

  const used = new Set(rows.map((row) => row.type));
  return options.filter((type) => !used.has(type));
}

export function planDragConnection(
  parts: ReadonlyMap<string, Part>,
  request: DragConnectionRequest,
): DragConnectionPlan {
  const { sourcePartId, sourceRowId, targetPartId } = request;
  if (sourcePartId === targetPartId) return { kind: 'self-connection' };
  const from = parts.get(sourcePartId);
  const to = parts.get(targetPartId);
  if (!from || !to) return { kind: 'missing-endpoint' };

  if (sourceRowId !== null) {
    const row = from.connects[sourceRowId];
    if (!row || !Object.hasOwn(from.connects, sourceRowId)) return { kind: 'missing-endpoint' };
    const targetSends = !isSendType(row.type);
    const targetTypes = availableTypes(to, targetSends);
    if (targetTypes.length === 0) return { kind: targetSends ? 'no-send-types' : 'no-receive-types' };
    return { kind: 'ready', channel: row.channel, source: { kind: 'existing', type: row.type }, targetTypes };
  }

  const types = availableTypes(from, true);
  const targetTypes = availableTypes(to, false);
  if (types.length === 0) return { kind: 'no-send-types' };
  if (targetTypes.length === 0) return { kind: 'no-receive-types' };

  try {
    const [channel] = allocateFreeChannels([...parts.values()], 1);
    return { kind: 'ready', channel: channel!, source: { kind: 'new', types }, targetTypes };
  } catch (error) {
    if (error instanceof InsufficientFreeChannelsError) return { kind: 'insufficient-free-channels' };
    throw error;
  }
}
