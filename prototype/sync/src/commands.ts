// 現行の編集操作を、すべて Change の列に変換する純粋関数。
// 画面からの編集をこの関数だけに通すと、「一部の操作だけ送られない」（#31）が起きる場所がなくなる。
import { REMOVE, type Change, type FieldEdit } from './changes.ts';
import { canonical, orderedParts, type Part, type SpaceState } from './model.ts';

export type Command =
  | { type: 'addPart'; part: Part }
  | { type: 'editPart'; id: string; edits: FieldEdit[] }
  | { type: 'movePart'; id: string; x: number; y: number }
  | { type: 'deletePart'; id: string }
  | { type: 'duplicatePart'; id: string; newId: string }
  | { type: 'bulkDelete'; ids: string[] }
  | { type: 'bulkAddTag'; ids: string[]; tag: string }
  | { type: 'shiftChannels'; from: number; to: number; delta: number }
  | { type: 'replaceChannel'; from: number; to: number }
  | { type: 'autoLayout'; positions: { id: string; x: number; y: number; order: number }[] }
  | { type: 'importParts'; parts: Part[] }
  | { type: 'replaceContents'; parts: Part[]; memos: Record<string, string> }
  | { type: 'setMemo'; ch: number; text: string | null }
  | { type: 'renameSpace'; name: string };

const clampChannel = (n: number) => Math.min(999, Math.max(1, n));
const nextOrder = (state: SpaceState) => (orderedParts(state).at(-1)?.order ?? 0) + 1000;

function remapChannels(state: SpaceState, map: (ch: number) => number): Change[] {
  const changes: Change[] = [];
  for (const part of state.parts.values()) {
    const edits: FieldEdit[] = [];
    for (const [rowId, row] of Object.entries(part.connects)) {
      const to = map(row.channel);
      if (to !== row.channel) edits.push({ path: ['connects', rowId, 'channel'], value: to });
    }
    if (edits.length) changes.push({ t: 'update', id: part.id, edits });
  }
  // メモは移動先へ移す。衝突した場合はまとめる（現行は片方が消える）。
  const moved: Record<string, string[]> = {};
  const touched = new Set<string>();
  for (const [ch, text] of Object.entries(state.memos)) {
    const to = String(map(Number(ch)));
    (moved[to] ??= []).push(text);
    if (to !== ch) {
      touched.add(ch);
      touched.add(to);
    }
  }
  for (const ch of touched) changes.push({ t: 'memo', ch, text: moved[ch]?.join(' / ') ?? null });
  return changes;
}

export function toChanges(state: SpaceState, command: Command): Change[] {
  switch (command.type) {
    case 'addPart':
      return [{ t: 'create', part: { ...command.part, order: nextOrder(state) } }];
    case 'editPart':
      return state.parts.has(command.id) ? [{ t: 'update', id: command.id, edits: command.edits }] : [];
    case 'movePart':
      return state.parts.has(command.id)
        ? [{ t: 'update', id: command.id, edits: [{ path: ['x'], value: command.x }, { path: ['y'], value: command.y }] }]
        : [];
    case 'deletePart':
      return state.parts.has(command.id) ? [{ t: 'delete', id: command.id }] : [];
    case 'duplicatePart': {
      const source = state.parts.get(command.id);
      if (!source) return [];
      const connects = Object.fromEntries(
        Object.entries(source.connects).map(([rowId, row]) => [`${command.newId}_${rowId}`, { ...row }]),
      );
      return [{
        t: 'create',
        part: {
          ...structuredClone(source), id: command.newId, name: `${source.name} (複製)`,
          order: nextOrder(state), x: source.x + 350, connects,
        },
      }];
    }
    case 'bulkDelete':
      return command.ids.filter((id) => state.parts.has(id)).map((id) => ({ t: 'delete', id }));
    case 'bulkAddTag':
      return command.ids
        .filter((id) => state.parts.has(id) && !state.parts.get(id)!.tags[command.tag])
        .map((id) => ({ t: 'update', id, edits: [{ path: ['tags', command.tag], value: true }] }));
    case 'shiftChannels':
      return remapChannels(state, (ch) =>
        ch >= command.from && ch <= command.to ? clampChannel(ch + command.delta) : ch);
    case 'replaceChannel':
      return remapChannels(state, (ch) => (ch === command.from ? command.to : ch));
    case 'autoLayout':
      return command.positions.flatMap((p): Change[] => {
        const part = state.parts.get(p.id);
        if (!part) return [];
        const edits = (['x', 'y', 'order'] as const)
          .filter((key) => part[key] !== p[key])
          .map((key) => ({ path: [key], value: p[key] }));
        return edits.length ? [{ t: 'update', id: p.id, edits }] : [];
      });
    case 'importParts': {
      const base = nextOrder(state);
      return command.parts.map((part, i) => ({ t: 'create', part: { ...part, order: base + i * 1000 } }));
    }
    case 'replaceContents': {
      const keep = new Set(command.parts.map((p) => p.id));
      const changes: Change[] = [...state.parts.keys()]
        .filter((id) => !keep.has(id))
        .map((id) => ({ t: 'delete', id }));
      for (const part of command.parts) {
        const current = state.parts.get(part.id);
        if (!current) {
          changes.push({ t: 'create', part });
          continue;
        }
        // 残るパーツは、違う項目だけを更新する（版番号を引き継ぐ）。
        const edits = (Object.keys(part) as (keyof Part)[])
          .filter((key) => key !== 'id' && canonical(current[key]) !== canonical(part[key]))
          .map((key) => ({ path: [key], value: part[key] }));
        if (edits.length) changes.push({ t: 'update', id: part.id, edits });
      }
      for (const ch of Object.keys(state.memos)) {
        if (!(ch in command.memos)) changes.push({ t: 'memo', ch, text: null });
      }
      for (const [ch, text] of Object.entries(command.memos)) changes.push({ t: 'memo', ch, text });
      return changes;
    }
    case 'setMemo':
      return [{ t: 'memo', ch: String(command.ch), text: command.text }];
    case 'renameSpace':
      return [{ t: 'rename', name: command.name }];
  }
}

export { REMOVE };
