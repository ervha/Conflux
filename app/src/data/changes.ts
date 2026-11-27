// 編集を「どの対象の、どの項目を、どう変えたか」で表す（評価ドキュメント P10）。
// 保存先への書き込み、保存の間引き、Undo が同じ単位を使う。
//
// 競合は項目ごとの後勝ちで解く（J3）。書き込みは変えた項目だけをフィールドパスで送るので、
// 別の項目・別のコネクト行・別のタグへの同時の変更は、両方残る。
import type { Part } from '@/domain';
import type { SpaceContent } from './model';

/** 項目の削除を表す値。 */
export const REMOVE: unique symbol = Symbol('remove');
export type Removable = unknown | typeof REMOVE;

export interface FieldEdit {
  /** 例: ['name']、['connects', rowId, 'channel']、['tags', 'ボス'] */
  readonly path: readonly string[];
  readonly value: Removable;
}

export type Change =
  /** パーツ文書を新しく書く。trashed はごみ箱に入れた状態で書く。 */
  | { readonly t: 'create'; readonly part: Part; readonly trashed?: boolean }
  /** 項目ごとの更新。 */
  | { readonly t: 'update'; readonly id: string; readonly edits: readonly FieldEdit[] }
  /** ソフト削除（ごみ箱へ移す）。 */
  | { readonly t: 'trash'; readonly id: string; readonly edits?: readonly FieldEdit[] }
  /** ごみ箱からの復元。 */
  | { readonly t: 'restore'; readonly part: Part; readonly edits?: readonly FieldEdit[] }
  /** 完全な削除（ごみ箱を空にする）。ごみ箱のパーツだけが対象。 */
  | { readonly t: 'purge'; readonly id: string }
  | { readonly t: 'memo'; readonly ch: string; readonly text: string | null }
  | { readonly t: 'rename'; readonly name: string };

export type PartChange = Extract<Change, { t: 'create' | 'update' | 'trash' | 'restore' | 'purge' }>;

export const changeTarget = (c: PartChange): string => (c.t === 'create' || c.t === 'restore' ? c.part.id : c.id);

export function getPath(target: unknown, path: readonly string[]): Removable {
  let node: unknown = target;
  for (const key of path) {
    if (node === null || typeof node !== 'object' || !(key in node)) return REMOVE;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/** target をその場で書き換える。途中の項目がなければ作る（削除のときは作らない）。 */
export function setPath(target: object, path: readonly string[], value: Removable): void {
  if (path.length === 0) throw new RangeError('フィールドパスが空です。');
  let node = target as Record<string, unknown>;
  for (const key of path.slice(0, -1)) {
    const child = node[key];
    if (typeof child !== 'object' || child === null) {
      if (value === REMOVE) return;
      node[key] = {};
    } else {
      node[key] = { ...(child as object) };
    }
    node = node[key] as Record<string, unknown>;
  }
  const last = path[path.length - 1]!;
  if (value === REMOVE) delete node[last];
  else node[last] = typeof value === 'object' && value !== null ? structuredClone(value) : value;
}

export function applyEdits(part: Part, edits: readonly FieldEdit[]): Part {
  const next = structuredClone(part);
  for (const e of edits) setPath(next, e.path, e.value);
  return next;
}

/** 入力は書き換えない。ごみ箱のパーツ（parts にないもの）への更新は無視する。 */
export function applyChanges(content: SpaceContent, changes: readonly Change[]): SpaceContent {
  if (changes.length === 0) return content;
  let parts: Map<string, Part> | undefined;
  let memos: Record<string, string> | undefined;
  let name = content.name;
  const mutableParts = () => (parts ??= new Map(content.parts));
  for (const c of changes) {
    switch (c.t) {
      case 'create':
        if (c.trashed) mutableParts().delete(c.part.id);
        else mutableParts().set(c.part.id, structuredClone(c.part));
        break;
      case 'update': {
        const map = mutableParts();
        const part = map.get(c.id);
        if (!part) break;
        map.set(c.id, applyEdits(part, c.edits));
        break;
      }
      case 'trash':
      case 'purge':
        mutableParts().delete(c.id);
        break;
      case 'restore': {
        const restored = c.edits?.length ? applyEdits(c.part, c.edits) : structuredClone(c.part);
        mutableParts().set(c.part.id, restored);
        break;
      }
      case 'memo':
        memos ??= { ...content.memos };
        if (c.text === null) delete memos[c.ch];
        else memos[c.ch] = c.text;
        break;
      case 'rename':
        name = c.name;
        break;
    }
  }
  return { name, parts: parts ?? content.parts, memos: memos ?? content.memos };
}

const isPrefix = (a: readonly string[], b: readonly string[]) => a.length <= b.length && a.every((k, i) => b[i] === k);

const cloneEdit = (e: FieldEdit): FieldEdit => ({
  path: [...e.path],
  value: e.value === REMOVE ? REMOVE : typeof e.value === 'object' && e.value !== null ? structuredClone(e.value) : e.value,
});

/** 同じ文書への2つの更新を、1つの更新にまとめる（順に当てた結果は変えない）。 */
export function mergeEdits(before: readonly FieldEdit[], after: readonly FieldEdit[]): FieldEdit[] {
  let result = before.map(cloneEdit);
  for (const edit of after) {
    // 同じ場所と、その下の古い編集は不要になる。
    result = result.filter((e) => !isPrefix(edit.path, e.path));
    const parent = result.find((e) => isPrefix(e.path, edit.path));
    if (parent && parent.value !== REMOVE && typeof parent.value === 'object' && parent.value !== null) {
      // 親をまるごと書く予定があれば、その値の中を直す（同じ書き込みに親子のパスを並べられないため）。
      const value = structuredClone(parent.value) as object;
      setPath(value, edit.path.slice(parent.path.length), edit.value);
      result[result.indexOf(parent)] = { path: parent.path, value };
    } else if (parent) {
      if (edit.value === REMOVE) continue;
      // 親を消す予定の後に子を書くなら、親を作り直す形にする。
      const value = {};
      setPath(value, edit.path.slice(parent.path.length), edit.value);
      result[result.indexOf(parent)] = { path: parent.path, value };
    } else {
      result.push(cloneEdit(edit));
    }
  }
  return result;
}

/** 文書ごとにまとめた、送る前の書き込み。 */
type Pending =
  | { w: 'create'; part: Part; trashed: boolean }
  | { w: 'update'; edits: FieldEdit[] }
  | { w: 'trash'; edits: FieldEdit[] }
  | { w: 'restore'; part: Part; edits: FieldEdit[] }
  | { w: 'purge' };

function step(prev: Pending | undefined, c: PartChange): Pending | undefined {
  if (c.t === 'create') {
    return { w: 'create', part: structuredClone(c.part), trashed: !!c.trashed };
  }
  if (c.t === 'restore') {
    const edits = c.edits ? c.edits.map(cloneEdit) : [];
    if (prev?.w === 'create') {
      return {
        w: 'create',
        part: edits.length ? applyEdits(c.part, edits) : structuredClone(c.part),
        trashed: false,
      };
    }
    if (prev?.w === 'purge') {
      return {
        w: 'create',
        part: edits.length ? applyEdits(c.part, edits) : structuredClone(c.part),
        trashed: false,
      };
    }
    return { w: 'restore', part: structuredClone(c.part), edits };
  }
  if (c.t === 'purge') {
    if (prev?.w === 'create') return undefined;
    return { w: 'purge' };
  }
  if (c.t === 'trash') {
    const extra = c.edits ?? [];
    if (!prev) return { w: 'trash', edits: extra.map(cloneEdit) };
    switch (prev.w) {
      case 'create':
        return {
          w: 'create',
          part: !prev.trashed && extra.length ? applyEdits(prev.part, extra) : prev.part,
          trashed: true,
        };
      case 'update':
      case 'restore':
        return { w: 'trash', edits: mergeEdits(prev.edits, extra) };
      case 'trash':
      case 'purge':
        return prev;
    }
  }
  // c.t === 'update'
  if (!prev) return { w: 'update', edits: c.edits.map(cloneEdit) };
  switch (prev.w) {
    case 'create':
      if (prev.trashed) return prev;
      return { w: 'create', part: applyEdits(prev.part, c.edits), trashed: false };
    case 'update':
      return { w: 'update', edits: mergeEdits(prev.edits, c.edits) };
    case 'restore':
      return { w: 'restore', part: prev.part, edits: mergeEdits(prev.edits, c.edits) };
    case 'trash':
    case 'purge':
      // ごみ箱に入った後・完全に消した後の通常更新は送らない。
      return prev;
  }
}

/**
 * 送る前の変更をまとめる。順に当てた結果は変えずに、1つの文書への書き込みを1つにする。
 * 同じバッチに同じ文書への書き込みを2つ並べない（ルールの評価が書き込みごとに前の状態を見るため）。
 */
export function coalesce(changes: readonly Change[]): Change[] {
  const parts = new Map<string, Pending>();
  const memos = new Map<string, Change & { t: 'memo' }>();
  let rename: (Change & { t: 'rename' }) | undefined;
  for (const c of changes) {
    if (c.t === 'memo') {
      memos.delete(c.ch);
      memos.set(c.ch, c);
    } else if (c.t === 'rename') {
      rename = c;
    } else {
      const id = changeTarget(c);
      const next = step(parts.get(id), c);
      if (next) parts.set(id, next);
      else parts.delete(id);
    }
  }
  const result: Change[] = [];
  for (const [id, p] of parts) {
    switch (p.w) {
      case 'create':
        result.push(p.trashed ? { t: 'create', part: p.part, trashed: true } : { t: 'create', part: p.part });
        break;
      case 'update':
        if (p.edits.length) result.push({ t: 'update', id, edits: p.edits });
        break;
      case 'trash':
        result.push(p.edits.length ? { t: 'trash', id, edits: p.edits } : { t: 'trash', id });
        break;
      case 'restore':
        result.push(p.edits.length ? { t: 'restore', part: p.part, edits: p.edits } : { t: 'restore', part: p.part });
        break;
      case 'purge':
        result.push({ t: 'purge', id });
        break;
    }
  }
  result.push(...memos.values());
  if (rename) result.push(rename);
  return result;
}
