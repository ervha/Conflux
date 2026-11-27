// 自分の操作だけを取り消す Undo。全体を巻き戻さないので、他の人の編集は残る。
// 自分が書いた値がそのまま残っている項目だけを戻し、他の人が変えた項目は飛ばして報告する。
import { REMOVE, applyChanges, getPath, type Change, type FieldEdit } from './changes.ts';
import { canonical, type SpaceState } from './model.ts';

export interface UndoEntry {
  /** 実行した変更。 */
  forward: Change[];
  /** 実行する前の内容。 */
  before: SpaceState;
}

const same = (a: unknown, b: unknown) => (a === REMOVE || b === REMOVE ? a === b : canonical(a) === canonical(b));

/** 現在の内容から、entry を取り消す変更を作る。 */
export function invert(entry: UndoEntry, current: SpaceState): { changes: Change[]; skipped: string[] } {
  const { forward, before } = entry;
  const after = applyChanges(before, forward);
  const changes: Change[] = [];
  const skipped: string[] = [];
  for (const c of forward) {
    if (c.t === 'create') {
      const now = current.parts.get(c.part.id);
      if (!now) continue;
      if (canonical(now) === canonical(after.parts.get(c.part.id))) changes.push({ t: 'delete', id: c.part.id });
      else skipped.push(`${c.part.id}: edited after creation`);
    } else if (c.t === 'delete') {
      const old = before.parts.get(c.id);
      if (!old) continue;
      if (current.parts.has(c.id)) skipped.push(`${c.id}: already exists`);
      else changes.push({ t: 'create', part: old });
    } else if (c.t === 'update') {
      const now = current.parts.get(c.id);
      if (!now) {
        skipped.push(`${c.id}: deleted by someone`);
        continue;
      }
      const edits: FieldEdit[] = [];
      for (const e of c.edits) {
        if (same(getPath(now, e.path), getPath(after.parts.get(c.id), e.path))) {
          edits.push({ path: e.path, value: getPath(before.parts.get(c.id), e.path) });
        } else skipped.push(`${c.id}: ${e.path.join('.')}`);
      }
      if (edits.length) changes.push({ t: 'update', id: c.id, edits });
    } else if (c.t === 'memo') {
      if ((current.memos[c.ch] ?? null) === c.text) {
        changes.push({ t: 'memo', ch: c.ch, text: before.memos[c.ch] ?? null });
      } else skipped.push(`memo ${c.ch}`);
    } else if (current.name === c.name) changes.push({ t: 'rename', name: before.name });
    else skipped.push('name');
  }
  return { changes, skipped };
}
