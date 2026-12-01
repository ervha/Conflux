// 自分の操作だけを取り消す Undo（評価ドキュメント P10・J3）。
// 自分が書いた値がそのまま残っている項目だけを戻し、他の人が後から変えた項目は飛ばして返す。
import { REMOVE, applyChanges, applyEdits, getPath, type Change, type FieldEdit } from './changes';
import { diffParts, trashRestoredPart } from './diffHistory';
import { canonical, type SpaceContent } from './model';

export const DEFAULT_UNDO_LIMIT = 100;

export interface UndoEntry {
  readonly forward: readonly Change[];
  readonly before: SpaceContent;
}

const sameValue = (a: unknown, b: unknown): boolean =>
  a === REMOVE || b === REMOVE ? a === b : canonical(a) === canonical(b);

/** 現在の内容から、entry を取り消す変更列を作る。戻せない項目は skipped に入れる。 */
export function invert(entry: UndoEntry, current: SpaceContent): { changes: Change[]; skipped: string[] } {
  const { forward, before } = entry;
  const after = applyChanges(before, forward);
  const changes: Change[] = [];
  const skipped: string[] = [];

  for (const c of forward) {
    switch (c.t) {
      case 'create': {
        if (c.trashed) break;
        const now = current.parts.get(c.part.id);
        if (!now) break;
        if (canonical(now) === canonical(after.parts.get(c.part.id))) {
          changes.push({ t: 'trash', id: c.part.id });
        } else {
          skipped.push(`${c.part.id}: edited after creation`);
        }
        break;
      }
      case 'trash': {
        const old = before.parts.get(c.id);
        if (!old) break;
        if (current.parts.has(c.id)) {
          skipped.push(`${c.id}: already exists`);
        } else {
          if (c.edits?.length) {
            const trashed = applyEdits(old, c.edits);
            changes.push({ t: 'restore', part: trashed, edits: diffParts(trashed, old) });
          } else {
            changes.push({ t: 'restore', part: structuredClone(old) });
          }
        }
        break;
      }
      case 'restore': {
        const now = current.parts.get(c.part.id);
        if (!now) break;
        if (canonical(now) === canonical(after.parts.get(c.part.id))) {
          changes.push(trashRestoredPart(c));
        } else {
          skipped.push(`${c.part.id}: edited after restore`);
        }
        break;
      }
      case 'update': {
        const now = current.parts.get(c.id);
        if (!now) {
          skipped.push(`${c.id}: deleted by someone`);
          break;
        }
        const beforePart = before.parts.get(c.id);
        const afterPart = after.parts.get(c.id);
        const edits: FieldEdit[] = [];
        for (const e of c.edits) {
          if (sameValue(getPath(now, e.path), getPath(afterPart, e.path))) {
            edits.push({ path: e.path, value: getPath(beforePart, e.path) });
          } else {
            skipped.push(`${c.id}: ${e.path.join('.')}`);
          }
        }
        if (edits.length) changes.push({ t: 'update', id: c.id, edits });
        break;
      }
      case 'purge':
        skipped.push(`${c.id}: permanently deleted`);
        break;
      case 'memo':
        if ((current.memos[c.ch] ?? null) === c.text) {
          changes.push({ t: 'memo', ch: c.ch, text: before.memos[c.ch] ?? null });
        } else {
          skipped.push(`memo ${c.ch}`);
        }
        break;
      case 'rename':
        if (current.name === c.name) {
          changes.push({ t: 'rename', name: before.name });
        } else {
          skipped.push('name');
        }
        break;
    }
  }
  return { changes, skipped };
}

/** 自分の操作の履歴（最大 maxEntries 件）。 */
export class UndoStack {
  private readonly undoList: UndoEntry[] = [];
  private readonly redoList: UndoEntry[] = [];
  private readonly maxEntries: number;

  constructor(maxEntries = DEFAULT_UNDO_LIMIT) {
    this.maxEntries = maxEntries;
  }

  get canUndo(): boolean {
    return this.undoList.length > 0;
  }

  get canRedo(): boolean {
    return this.redoList.length > 0;
  }

  get undoCount(): number {
    return this.undoList.length;
  }

  get redoCount(): number {
    return this.redoList.length;
  }

  push(entry: UndoEntry): void {
    if (entry.forward.length === 0) return;
    this.undoList.push(entry);
    if (this.undoList.length > this.maxEntries) this.undoList.shift();
    this.redoList.length = 0;
  }

  takeUndo(current: SpaceContent): { changes: Change[]; skipped: string[] } | null {
    const entry = this.undoList.pop();
    if (!entry) return null;
    const inverted = invert(entry, current);
    if (inverted.changes.length > 0) {
      this.redoList.push({ forward: inverted.changes, before: current });
      if (this.redoList.length > this.maxEntries) this.redoList.shift();
    }
    return inverted;
  }

  takeRedo(current: SpaceContent): { changes: Change[]; skipped: string[] } | null {
    const entry = this.redoList.pop();
    if (!entry) return null;
    const inverted = invert(entry, current);
    if (inverted.changes.length > 0) {
      this.undoList.push({ forward: inverted.changes, before: current });
      if (this.undoList.length > this.maxEntries) this.undoList.shift();
    }
    return inverted;
  }

  clear(): void {
    this.undoList.length = 0;
    this.redoList.length = 0;
  }
}
