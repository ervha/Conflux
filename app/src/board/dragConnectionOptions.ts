import { planDragConnection, type DragConnectionPlan, type DragConnectionRequest } from '@/analysis/dragConnection';
import { CUBE_TYPES, isSendType, sortConnectRows, type Part } from '@/domain';

export const NEW_CONNECTION_HANDLE_ID = 'new-connection';

type ReadyPlan = Extract<DragConnectionPlan, { kind: 'ready' }>;

export interface DragConnectionOption {
  readonly request: DragConnectionRequest;
  readonly plan: ReadyPlan;
  readonly rowLabel?: string;
}

const reason = {
  'self-connection': '同じパーツには接続できません。',
  'missing-endpoint': '接続するパーツまたは行が見つかりません。',
  'no-send-types': '送信側のパーツに追加できる送信種別がありません。',
  'no-receive-types': '受信側のパーツに未使用の受信種別がありません。',
  'insufficient-free-channels': '空きチャンネルがありません。',
} satisfies Record<Exclude<DragConnectionPlan['kind'], 'ready'>, string>;

export function dragConnectionOptions(parts: ReadonlyMap<string, Part>, request: DragConnectionRequest) {
  const plan = planDragConnection(parts, request);
  if (plan.kind === 'ready') return { options: [{ request, plan }], error: null };
  if (plan.kind !== 'no-send-types' || request.sourceRowId !== null) {
    return { options: [], error: reason[plan.kind] };
  }

  const source = parts.get(request.sourcePartId);
  if (!source) return { options: [], error: reason['missing-endpoint'] };
  const sendRows = sortConnectRows(source.connects).filter((row) => isSendType(row.type));
  if (sendRows.length === 0 || sendRows.length < CUBE_TYPES[source.cubeType].maxSend) {
    return { options: [], error: reason[plan.kind] };
  }

  const options: DragConnectionOption[] = [];
  for (const row of sendRows) {
    const existingRequest = { ...request, sourceRowId: row.id };
    const existingPlan = planDragConnection(parts, existingRequest);
    if (existingPlan.kind === 'ready') {
      options.push({ request: existingRequest, plan: existingPlan, rowLabel: row.label });
    }
  }
  return { options, error: options.length > 0 ? null : reason['no-receive-types'] };
}
