// 編集を「どの対象の、どの項目を、どう変えたか」で表す。
// 保存層（3方式）、保存の間引き、Undo が同じ単位を使う（棚卸し P10 の案）。
import { cloneState, type Part, type SpaceState } from './model.ts';

/** 項目の削除を表す値。 */
export const REMOVE: unique symbol = Symbol('remove');

export interface FieldEdit {
  /** 例: ['name']、['connects', rowId, 'channel']、['tags', 'ボス'] */
  path: string[];
  value: unknown;
}

export type Change =
  | { t: 'create'; part: Part }
  | { t: 'update'; id: string; edits: FieldEdit[] }
  | { t: 'delete'; id: string }
  | { t: 'memo'; ch: string; text: string | null }
  | { t: 'rename'; name: string };

export function getPath(target: unknown, path: string[]): unknown {
  let node: any = target;
  for (const key of path) {
    if (node === null || typeof node !== 'object' || !(key in node)) return REMOVE;
    node = node[key];
  }
  return node;
}

export function setPath(target: object, path: string[], value: unknown): void {
  let node: any = target;
  for (const key of path.slice(0, -1)) {
    if (typeof node[key] !== 'object' || node[key] === null) node[key] = {};
    node = node[key];
  }
  const last = path[path.length - 1]!;
  if (value === REMOVE) delete node[last];
  else node[last] = typeof value === 'object' ? structuredClone(value) : value;
}

/** 入力は書き換えない。存在しないパーツへの更新は無視する。 */
export function applyChanges(state: SpaceState, changes: Change[]): SpaceState {
  const next = cloneState(state);
  for (const change of changes) {
    switch (change.t) {
      case 'create':
        next.parts.set(change.part.id, structuredClone(change.part));
        break;
      case 'update': {
        const part = next.parts.get(change.id);
        if (part) for (const e of change.edits) setPath(part, e.path, e.value);
        break;
      }
      case 'delete':
        next.parts.delete(change.id);
        break;
      case 'memo':
        if (change.text === null) delete next.memos[change.ch];
        else next.memos[change.ch] = change.text;
        break;
      case 'rename':
        next.name = change.name;
        break;
    }
  }
  return next;
}

const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((k, i) => b[i] === k);

function mergeEdits(before: FieldEdit[], after: FieldEdit[]): FieldEdit[] {
  let result = before.map((e) => ({ ...e }));
  for (const edit of after) {
    // 同じ場所と、その下の古い編集は不要になる。
    result = result.filter((e) => !isPrefix(edit.path, e.path));
    const parent = result.find((e) => isPrefix(e.path, edit.path));
    if (parent && parent.value !== REMOVE) {
      // 親をまるごと書く予定があれば、その値の中を直す（同じ書き込みに親子を並べられないため）。
      const value = structuredClone(parent.value) as object;
      setPath(value, edit.path.slice(parent.path.length), edit.value);
      parent.value = value;
    } else if (!parent) {
      result.push({ ...edit });
    }
  }
  return result;
}

/** 送信前の変更をまとめる。順に適用した結果は変えずに、書き込みの数を減らす。 */
export function coalesce(changes: Change[]): Change[] {
  const parts = new Map<string, Change & { t: 'create' | 'update' | 'delete' }>();
  const order: string[] = [];
  const memos = new Map<string, Change & { t: 'memo' }>();
  let rename: (Change & { t: 'rename' }) | undefined;
  const createdHere = new Set<string>();

  for (const change of changes) {
    if (change.t === 'memo') {
      memos.set(change.ch, change);
      continue;
    }
    if (change.t === 'rename') {
      rename = change;
      continue;
    }
    const id = change.t === 'create' ? change.part.id : change.id;
    const prev = parts.get(id);
    if (!order.includes(id)) order.push(id);
    if (change.t === 'create') {
      if (!prev) createdHere.add(id);
      parts.set(id, { t: 'create', part: structuredClone(change.part) });
    } else if (change.t === 'delete') {
      // 未送信の作成を削除するなら、何も送らない。
      if (createdHere.has(id)) parts.delete(id);
      else parts.set(id, change);
    } else if (!prev) {
      parts.set(id, change);
    } else if (prev.t === 'create') {
      for (const e of change.edits) setPath(prev.part, e.path, e.value);
    } else if (prev.t === 'update') {
      parts.set(id, { t: 'update', id, edits: mergeEdits(prev.edits, change.edits) });
    }
    // 削除の後の更新は捨てる。
  }

  const result: Change[] = [];
  for (const id of order) {
    const c = parts.get(id);
    if (c) result.push(c);
  }
  result.push(...memos.values());
  if (rename) result.push(rename);
  return result;
}
