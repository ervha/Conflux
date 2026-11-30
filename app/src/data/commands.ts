// すべての編集操作を Change の列へ変換する純粋関数（評価ドキュメント P10・#31-5）。
// 画面の操作をこの1か所に通すことで、保存漏れや経路の食い違いを防ぐ。
import { applyChannelPlan, planReplace, planShift, type ChannelMemos, type ChannelPlan } from '@/analysis/channels';
import { planDragConnection, type DragConnectionRequest } from '@/analysis/dragConnection';
import {
  CubeType,
  defaultCubeParams,
  isTimerCube,
  sortConnectRows,
  type ConnectRow,
  type ConnectTypeId,
  type CubeTypeId,
  type Part,
} from '@/domain';
import type { Point, Positions } from '@/layout';
import type { PartTemplate } from '@/templates/schema';
import { planTemplateApplication } from '@/templates/template';
import { REMOVE, type Change, type FieldEdit } from './changes';
import { orderedParts, randomId, type MemoMap, type SpaceContent } from './model';
import { keyBetween, keysBetween } from './orderKey';

export type Command =
  | { readonly type: 'addPart'; readonly part: Part }
  | { readonly type: 'editPart'; readonly id: string; readonly edits: readonly FieldEdit[]; readonly debounced?: boolean }
  | { readonly type: 'changeCubeType'; readonly id: string; readonly cubeType: CubeTypeId }
  | { readonly type: 'movePart'; readonly id: string; readonly x: number; readonly y: number }
  | { readonly type: 'moveParts'; readonly positions: Positions }
  | {
      readonly type: 'reorderPart';
      readonly id: string;
      readonly afterId: string | null;
      readonly beforeId: string | null;
    }
  | { readonly type: 'deletePart'; readonly id: string }
  | { readonly type: 'restorePart'; readonly part: Part }
  | { readonly type: 'purgePart'; readonly id: string }
  | { readonly type: 'emptyTrash'; readonly ids: readonly string[] }
  | { readonly type: 'duplicatePart'; readonly id: string; readonly newId?: string }
  | { readonly type: 'bulkDelete'; readonly ids: readonly string[] }
  | { readonly type: 'bulkAddTag'; readonly ids: readonly string[]; readonly tag: string }
  | { readonly type: 'bulkRemoveTag'; readonly ids: readonly string[]; readonly tag: string }
  | {
      readonly type: 'connectParts';
      readonly request: DragConnectionRequest;
      readonly channel: number;
      readonly sourceType: ConnectTypeId;
      readonly targetType: ConnectTypeId;
      readonly label?: string;
    }
  | { readonly type: 'applyChannelPlan'; readonly plan: ChannelPlan; readonly memoChoices?: ReadonlyMap<number, string> }
  | {
      readonly type: 'shiftChannels';
      readonly from?: number;
      readonly to?: number;
      readonly offset: number;
      readonly memoChoices?: ReadonlyMap<number, string>;
    }
  | {
      readonly type: 'replaceChannel';
      readonly from: number;
      readonly to: number;
      readonly memoChoices?: ReadonlyMap<number, string>;
    }
  | { readonly type: 'autoLayout'; readonly positions: Positions }
  | { readonly type: 'applyTemplate'; readonly template: PartTemplate; readonly origin: Point }
  | { readonly type: 'importParts'; readonly parts: readonly Part[] }
  | { readonly type: 'setMemo'; readonly ch: number; readonly text: string | null; readonly debounced?: boolean }
  | { readonly type: 'renameSpace'; readonly name: string };

/** 保存の間引き（300ms + 上限 1 秒）を使う操作か。確定・単発の操作は即時送信する。 */
export function isDebouncedCommand(command: Command): boolean {
  if (command.type === 'setMemo') return command.debounced !== false;
  if (command.type === 'editPart') return command.debounced === true;
  return false;
}

function lastOrder(content: SpaceContent): string | null {
  return orderedParts(content).at(-1)?.order ?? null;
}

export function toChannelMemos(memos: MemoMap): ChannelMemos {
  const map = new Map<number, string>();
  for (const [key, text] of Object.entries(memos)) {
    const ch = Number(key);
    if (Number.isInteger(ch) && text !== '') map.set(ch, text);
  }
  return map;
}

function channelPlanToChanges(
  content: SpaceContent,
  plan: ChannelPlan,
  memoChoices?: ReadonlyMap<number, string>,
): Change[] {
  const parts = orderedParts(content);
  const currentMemos = toChannelMemos(content.memos);
  const applied = applyChannelPlan(parts, currentMemos, plan, memoChoices);

  const editsByPart = new Map<string, FieldEdit[]>();
  for (const rowChange of plan.rowChanges) {
    let list = editsByPart.get(rowChange.partId);
    if (!list) editsByPart.set(rowChange.partId, (list = []));
    list.push({ path: ['connects', rowChange.rowId, 'channel'], value: rowChange.to });
  }

  const changes: Change[] = [];
  for (const part of parts) {
    const edits = editsByPart.get(part.id);
    if (edits?.length) changes.push({ t: 'update', id: part.id, edits });
  }

  for (const ch of currentMemos.keys()) {
    if (!applied.memos.has(ch)) {
      changes.push({ t: 'memo', ch: String(ch), text: null });
    }
  }
  for (const [ch, text] of applied.memos) {
    if (currentMemos.get(ch) !== text) {
      changes.push({ t: 'memo', ch: String(ch), text });
    }
  }
  return changes;
}

function reorderChanges(
  content: SpaceContent,
  id: string,
  afterId: string | null,
  beforeId: string | null,
): Change[] {
  const part = content.parts.get(id);
  if (!part || afterId === id || beforeId === id) return [];
  if (afterId === null && beforeId === null) return [];

  const sorted = orderedParts(content);
  const others = sorted.filter((p) => p.id !== id);
  if (others.length === 0) return [];

  const afterIdx = afterId !== null ? others.findIndex((p) => p.id === afterId) : -1;
  const beforeIdx = beforeId !== null ? others.findIndex((p) => p.id === beforeId) : others.length;
  if (afterId !== null && afterIdx < 0) return [];
  if (beforeId !== null && beforeIdx < 0) return [];
  if (afterIdx >= beforeIdx) return [];

  const leftIdx = afterId !== null ? afterIdx : beforeIdx - 1;
  const rightIdx = beforeId !== null ? beforeIdx : afterIdx + 1;
  const left = leftIdx >= 0 ? others[leftIdx]! : null;
  const right = rightIdx < others.length ? others[rightIdx]! : null;

  if (!left || !right || left.order < right.order) {
    // すでに目的の位置に正しい順序で入っている場合は書かない。
    const currentIdx = sorted.findIndex((p) => p.id === id);
    const targetIdx = leftIdx + 1;
    const validLeft = !left || left.order < part.order;
    const validRight = !right || part.order < right.order;
    if (currentIdx === targetIdx && validLeft && validRight) return [];

    const nextOrder = keyBetween(left?.order ?? null, right?.order ?? null);
    if (nextOrder === part.order) return [];
    return [{ t: 'update', id: part.id, edits: [{ path: ['order'], value: nextOrder }] }];
  }

  // 同時追加などで同じ order が並んでいる区間だけを最小限で詰め直す。
  const collided = left.order;
  let start = leftIdx;
  while (start > 0 && others[start - 1]!.order === collided) start--;
  let end = rightIdx;
  while (end + 1 < others.length && others[end + 1]!.order === collided) end++;

  const lower = start > 0 ? others[start - 1]!.order : null;
  const upper = end + 1 < others.length ? others[end + 1]!.order : null;
  const sequence: Part[] = [
    ...others.slice(start, leftIdx + 1),
    part,
    ...others.slice(rightIdx, end + 1),
  ];
  const newKeys = keysBetween(lower, upper, sequence.length);
  const changes: Change[] = [];
  for (let i = 0; i < sequence.length; i++) {
    const item = sequence[i]!;
    const key = newKeys[i]!;
    if (item.order !== key) {
      changes.push({ t: 'update', id: item.id, edits: [{ path: ['order'], value: key }] });
    }
  }
  return changes;
}

function connectRowAddition(part: Part, type: ConnectTypeId, channel: number, label: string): Change {
  const last = sortConnectRows(part.connects).at(-1);
  const row: ConnectRow = { type, channel, label, order: keyBetween(last?.order ?? null, null) };
  return { t: 'update', id: part.id, edits: [{ path: ['connects', randomId()], value: row }] };
}

export function toChanges(content: SpaceContent, spaceId: string, command: Command): Change[] {
  switch (command.type) {
    case 'addPart': {
      const order = keyBetween(lastOrder(content), null);
      return [{ t: 'create', part: { ...structuredClone(command.part), spaceId, order } }];
    }
    case 'editPart':
      if (!content.parts.has(command.id) || command.edits.length === 0) return [];
      return [{ t: 'update', id: command.id, edits: command.edits }];
    case 'changeCubeType': {
      const part = content.parts.get(command.id);
      if (!part || part.cubeType === command.cubeType) return [];
      const prevDefaults = defaultCubeParams(part.cubeType);
      const nextDefaults = defaultCubeParams(command.cubeType);
      const nextKeys = new Set(Object.keys(nextDefaults));
      const edits: FieldEdit[] = [{ path: ['cubeType'], value: command.cubeType }];
      for (const key of Object.keys(prevDefaults)) {
        if (!nextKeys.has(key)) edits.push({ path: [key], value: REMOVE });
      }
      const preserveTimer = isTimerCube(part.cubeType) && isTimerCube(command.cubeType);
      const record = part as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(nextDefaults)) {
        if (preserveTimer && key in record && record[key] !== undefined) continue;
        const nextValue = key === 'timerInitialSeconds' && part.cubeType === CubeType.timerA
          ? part.timerSendSeconds
          : key === 'timerSendSeconds' && part.cubeType === CubeType.timerB
            ? part.timerInitialSeconds
            : value;
        edits.push({ path: [key], value: nextValue });
      }
      return [{ t: 'update', id: part.id, edits }];
    }
    case 'movePart': {
      const part = content.parts.get(command.id);
      if (!part) return [];
      const edits: FieldEdit[] = [];
      if (part.x !== command.x) edits.push({ path: ['x'], value: command.x });
      if (part.y !== command.y) edits.push({ path: ['y'], value: command.y });
      return edits.length ? [{ t: 'update', id: part.id, edits }] : [];
    }
    case 'reorderPart':
      return reorderChanges(content, command.id, command.afterId, command.beforeId);
    case 'deletePart':
      return content.parts.has(command.id) ? [{ t: 'trash', id: command.id }] : [];
    case 'restorePart':
      return [{ t: 'restore', part: { ...structuredClone(command.part), spaceId } }];
    case 'purgePart':
      return [{ t: 'purge', id: command.id }];
    case 'emptyTrash':
      return command.ids.map((id) => ({ t: 'purge', id }));
    case 'duplicatePart': {
      const source = content.parts.get(command.id);
      if (!source) return [];
      const part: Part = {
        ...structuredClone(source),
        id: command.newId ?? randomId(),
        spaceId,
        order: keyBetween(lastOrder(content), null),
        x: source.x + 350,
      };
      return [{ t: 'create', part }];
    }
    case 'bulkDelete':
      return command.ids.filter((id) => content.parts.has(id)).map((id) => ({ t: 'trash', id }));
    case 'bulkAddTag':
      return command.ids
        .filter((id) => {
          const part = content.parts.get(id);
          return part !== undefined && !part.tags[command.tag];
        })
        .map((id) => ({ t: 'update', id, edits: [{ path: ['tags', command.tag], value: true }] }));
    case 'bulkRemoveTag':
      return command.ids
        .filter((id) => {
          const part = content.parts.get(id);
          return part !== undefined && part.tags[command.tag] === true;
        })
        .map((id) => ({ t: 'update', id, edits: [{ path: ['tags', command.tag], value: REMOVE }] }));
    case 'connectParts': {
      const { request, channel, sourceType, targetType, label = '' } = command;
      const plan = planDragConnection(content.parts, request);
      if (plan.kind !== 'ready' || plan.channel !== channel || !plan.targetTypes.includes(targetType)) return [];

      const target = content.parts.get(request.targetPartId)!;
      if (plan.source.kind === 'existing') {
        return plan.source.type === sourceType ? [connectRowAddition(target, targetType, channel, label)] : [];
      }
      if (!plan.source.types.includes(sourceType)) return [];

      const source = content.parts.get(request.sourcePartId)!;
      return [connectRowAddition(source, sourceType, channel, label), connectRowAddition(target, targetType, channel, label)];
    }
    case 'applyChannelPlan':
      return channelPlanToChanges(content, command.plan, command.memoChoices);
    case 'shiftChannels': {
      const plan = planShift(orderedParts(content), toChannelMemos(content.memos), {
        from: command.from,
        to: command.to,
        offset: command.offset,
      });
      return channelPlanToChanges(content, plan, command.memoChoices);
    }
    case 'replaceChannel': {
      const plan = planReplace(orderedParts(content), toChannelMemos(content.memos), command.from, command.to);
      return channelPlanToChanges(content, plan, command.memoChoices);
    }
    case 'moveParts':
    case 'autoLayout': {
      // 評価ドキュメント P05: 自動整列・一括移動は座標だけを変え、パーツの順序は変えない。
      const changes: Change[] = [];
      for (const [id, pos] of command.positions) {
        const part = content.parts.get(id);
        if (!part) continue;
        const edits: FieldEdit[] = [];
        if (part.x !== pos.x) edits.push({ path: ['x'], value: pos.x });
        if (part.y !== pos.y) edits.push({ path: ['y'], value: pos.y });
        if (edits.length) changes.push({ t: 'update', id, edits });
      }
      return changes;
    }
    case 'applyTemplate': {
      const plan = planTemplateApplication(
        command.template, orderedParts(content), toChannelMemos(content.memos), command.origin,
      );
      const orders = keysBetween(lastOrder(content), null, plan.parts.length);
      const changes: Change[] = plan.parts.map((part, index) => {
        const rows = sortConnectRows(part.connects);
        const rowOrders = keysBetween(null, null, rows.length);
        const connects = Object.fromEntries(rows.map(({ type, label, channel }, i) =>
          [randomId(), { type, label, channel, order: rowOrders[i]! }],
        ));
        return {
          t: 'create',
          part: { ...part, id: randomId(), spaceId, order: orders[index]!, connects },
        };
      });
      for (const [ch, text] of plan.memos) changes.push({ t: 'memo', ch: String(ch), text });
      return changes;
    }
    case 'importParts': {
      if (command.parts.length === 0) return [];
      const orders = keysBetween(lastOrder(content), null, command.parts.length);
      return command.parts.map((part, i) => ({
        t: 'create',
        part: { ...structuredClone(part), spaceId, order: orders[i]! },
      }));
    }
    case 'setMemo': {
      const ch = String(command.ch);
      const next = command.text === null || command.text === '' ? null : command.text;
      const current = content.memos[ch] ?? null;
      if (current === next) return [];
      return [{ t: 'memo', ch, text: next }];
    }
    case 'renameSpace':
      return content.name === command.name ? [] : [{ t: 'rename', name: command.name }];
  }
}
