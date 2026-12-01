// 編集の差分履歴（J6）。
// Change ごとの正方向・逆方向の差分を保持し、30 日以内の任意のポイントインタイムへ巻き戻せるようにする。
// UndoStack（メモリ上の自分の操作取り消し）およびシミュレーションタイムラインとは独立して管理する。
import { OPTIONAL_CUBE_PARAM_KEYS, formatChannel, partShapeSchema, savedPartShapeSchema, type ConnectRow, type Part } from '@/domain';
import {
  REMOVE,
  applyChanges,
  applyEdits,
  getPath,
  mergeEdits,
  type Change,
  type FieldEdit,
  type Removable,
} from './changes';
import type { Command } from './commands';
import { quarantineKey, type KeyValueStore } from './guest/localStore';
import type { SpaceContent } from './model';

export const DIFF_HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const DIFF_HISTORY_SCHEMA_VERSION = 2;

const REMOVE_SENTINEL = { __confluxRemove: true } as const;

export const isHistoryExpired = (timestamp: number, now: number): boolean =>
  now - timestamp >= DIFF_HISTORY_RETENTION_MS;

export type DiffHistorySource = 'guest' | 'cloud';
export type DiffEntryOrigin = 'edit' | 'undo' | 'redo' | 'rewind';

export interface DiffHistoryEntry {
  readonly id: string;
  readonly spaceId: string;
  readonly source: DiffHistorySource;
  readonly timestamp: number;
  readonly seq: number;
  readonly origin: DiffEntryOrigin;
  readonly summary: string;
  readonly changes: readonly Change[];
  readonly inverse: readonly Change[];
}

export type RewindTarget =
  | { readonly kind: 'after'; readonly entryId: string }
  | { readonly kind: 'before-oldest' };

export interface DiffHistoryStorage {
  list(spaceId: string, now?: number): Promise<DiffHistoryEntry[]>;
  append(entry: DiffHistoryEntry, now?: number): Promise<void>;
  pruneExpired(spaceId?: string, now?: number): Promise<number>;
  removeSpace(spaceId: string): Promise<void>;
  clearBySource(source: DiffHistorySource): Promise<void>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRemoveSentinel(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    value.__confluxRemove === true &&
    Object.keys(value).length === 1
  );
}

function cloneRemovable(value: Removable): Removable {
  if (value === REMOVE) return REMOVE;
  if (typeof value === 'object' && value !== null) return structuredClone(value);
  return value;
}

export function cloneChanges(changes: readonly Change[]): Change[] {
  return changes.map((c) => {
    switch (c.t) {
      case 'create':
        return c.trashed
          ? { t: 'create', part: structuredClone(c.part), trashed: true }
          : { t: 'create', part: structuredClone(c.part) };
      case 'update':
        return {
          t: 'update',
          id: c.id,
          edits: c.edits.map((e) => ({ path: [...e.path], value: cloneRemovable(e.value) })),
        };
      case 'trash':
        return c.edits?.length
          ? {
              t: 'trash',
              id: c.id,
              edits: c.edits.map((e) => ({ path: [...e.path], value: cloneRemovable(e.value) })),
            }
          : { t: 'trash', id: c.id };
      case 'restore':
        return c.edits?.length
          ? {
              t: 'restore',
              part: structuredClone(c.part),
              edits: c.edits.map((e) => ({ path: [...e.path], value: cloneRemovable(e.value) })),
            }
          : { t: 'restore', part: structuredClone(c.part) };
      case 'purge':
        return { t: 'purge', id: c.id };
      case 'memo':
        return { t: 'memo', ch: c.ch, text: c.text };
      case 'rename':
        return { t: 'rename', name: c.name };
    }
  });
}

function encodeRemovable(value: Removable): unknown {
  if (value === REMOVE) return { ...REMOVE_SENTINEL };
  if (typeof value === 'object' && value !== null) return structuredClone(value);
  return value;
}

function decodeRemovable(value: unknown): Removable {
  if (isRemoveSentinel(value)) return REMOVE;
  if (typeof value === 'object' && value !== null) return structuredClone(value);
  return value;
}

function serializeEdit(edit: FieldEdit): { readonly path: readonly string[]; readonly value: unknown } {
  return { path: [...edit.path], value: encodeRemovable(edit.value) };
}

function deserializeEdits(raw: unknown): FieldEdit[] {
  if (!Array.isArray(raw)) throw new Error('edits が配列ではありません。');
  return raw.map((item) => {
    if (!isPlainObject(item) || !Array.isArray(item.path) || item.path.length === 0) {
      throw new Error('FieldEdit の形式が不正です。');
    }
    const path = item.path.map((segment) => {
      if (typeof segment !== 'string') throw new Error('FieldEdit.path が文字列配列ではありません。');
      return segment;
    });
    const value = decodeRemovable(item.value);
    if (path.length === 1 && path[0] === 'initialDisabled' && typeof value === 'boolean') {
      return { path: ['isConnectEnabled'], value: !value };
    }
    return { path, value };
  });
}

export function serializeChanges(changes: readonly Change[]): unknown[] {
  return changes.map((c) => {
    switch (c.t) {
      case 'create':
        return c.trashed
          ? { t: 'create', part: structuredClone(c.part), trashed: true }
          : { t: 'create', part: structuredClone(c.part) };
      case 'update':
        return { t: 'update', id: c.id, edits: c.edits.map(serializeEdit) };
      case 'trash':
        return c.edits?.length
          ? { t: 'trash', id: c.id, edits: c.edits.map(serializeEdit) }
          : { t: 'trash', id: c.id };
      case 'restore':
        return c.edits?.length
          ? { t: 'restore', part: structuredClone(c.part), edits: c.edits.map(serializeEdit) }
          : { t: 'restore', part: structuredClone(c.part) };
      case 'purge':
        return { t: 'purge', id: c.id };
      case 'memo':
        return { t: 'memo', ch: c.ch, text: c.text };
      case 'rename':
        return { t: 'rename', name: c.name };
    }
  });
}

export function deserializeChanges(raw: unknown): Change[] {
  if (!Array.isArray(raw)) throw new Error('changes が配列ではありません。');
  return raw.map((item) => {
    if (!isPlainObject(item) || typeof item.t !== 'string') {
      throw new Error('Change の形式が不正です。');
    }
    switch (item.t) {
      case 'create': {
        const parsed = savedPartShapeSchema.safeParse(item.part);
        if (!parsed.success) throw new Error('create Change のパーツが不正です。');
        return item.trashed === true
          ? { t: 'create', part: parsed.data, trashed: true }
          : { t: 'create', part: parsed.data };
      }
      case 'update': {
        if (typeof item.id !== 'string' || item.id === '') throw new Error('update Change の id が不正です。');
        return { t: 'update', id: item.id, edits: deserializeEdits(item.edits) };
      }
      case 'trash': {
        if (typeof item.id !== 'string' || item.id === '') throw new Error('trash Change の id が不正です。');
        return item.edits !== undefined
          ? { t: 'trash', id: item.id, edits: deserializeEdits(item.edits) }
          : { t: 'trash', id: item.id };
      }
      case 'restore': {
        const parsed = savedPartShapeSchema.safeParse(item.part);
        if (!parsed.success) throw new Error('restore Change のパーツが不正です。');
        return item.edits === undefined
          ? { t: 'restore', part: parsed.data }
          : { t: 'restore', part: parsed.data, edits: deserializeEdits(item.edits) };
      }
      case 'purge': {
        if (typeof item.id !== 'string' || item.id === '') throw new Error('purge Change の id が不正です。');
        return { t: 'purge', id: item.id };
      }
      case 'memo': {
        if (typeof item.ch !== 'string' || (item.text !== null && typeof item.text !== 'string')) {
          throw new Error('memo Change の形式が不正です。');
        }
        return { t: 'memo', ch: item.ch, text: item.text };
      }
      case 'rename': {
        if (typeof item.name !== 'string') throw new Error('rename Change の形式が不正です。');
        return { t: 'rename', name: item.name };
      }
      default:
        throw new Error(`不明な Change 種別です: ${item.t}`);
    }
  });
}

/** forward の適用前後の整合を保ったまま、現在状態から直前状態へ戻す逆差分列を作る。 */
export function computeInverseChanges(before: SpaceContent, forward: readonly Change[]): Change[] {
  let cursor = before;
  const invList: Change[] = [];

  for (const c of forward) {
    switch (c.t) {
      case 'create': {
        if (c.trashed) break;
        const prev = cursor.parts.get(c.part.id);
        if (prev) {
          invList.push({ t: 'restore', part: structuredClone(prev) });
        } else {
          invList.push({ t: 'trash', id: c.part.id });
        }
        break;
      }
      case 'update': {
        const beforePart = cursor.parts.get(c.id);
        if (!beforePart) break;
        let partCursor = beforePart;
        const revEdits: FieldEdit[] = [];
        for (const edit of c.edits) {
          const prevVal = getPath(partCursor, edit.path);
          revEdits.unshift({ path: [...edit.path], value: cloneRemovable(prevVal) });
          partCursor = applyEdits(partCursor, [edit]);
        }
        const merged = mergeEdits([], revEdits);
        if (merged.length > 0) {
          invList.push({ t: 'update', id: c.id, edits: merged });
        }
        break;
      }
      case 'trash': {
        const beforePart = cursor.parts.get(c.id);
        if (beforePart) {
          invList.push({ t: 'restore', part: structuredClone(beforePart) });
        }
        break;
      }
      case 'restore': {
        const prev = cursor.parts.get(c.part.id);
        if (prev) {
          invList.push({ t: 'restore', part: structuredClone(prev) });
        } else {
          invList.push(trashRestoredPart(c));
        }
        break;
      }
      case 'purge':
        break;
      case 'memo': {
        const prevText = cursor.memos[c.ch] ?? null;
        if (prevText !== c.text) {
          invList.push({ t: 'memo', ch: c.ch, text: prevText });
        }
        break;
      }
      case 'rename':
        if (cursor.name !== c.name) {
          invList.push({ t: 'rename', name: cursor.name });
        }
        break;
    }
    cursor = applyChanges(cursor, [c]);
  }

  invList.reverse();
  return invList;
}

const SCALAR_PART_KEYS = [
  'name',
  'description',
  'order',
  'isVisible',
  'isTouchable',
  'isAccessible',
  'isConnectEnabled',
  'x',
  'y',
  'cubeType',
] as const;

const CONNECT_ROW_FIELDS = ['type', 'channel', 'label', 'order'] as const;

export function diffParts(currentPart: Part, targetPart: Part): FieldEdit[] {
  const edits: FieldEdit[] = [];
  const curRec = currentPart as unknown as Record<string, unknown>;
  const tgtRec = targetPart as unknown as Record<string, unknown>;

  for (const key of SCALAR_PART_KEYS) {
    if (curRec[key] !== tgtRec[key]) {
      edits.push({ path: [key], value: tgtRec[key] });
    }
  }

  for (const key of OPTIONAL_CUBE_PARAM_KEYS) {
    const hasCur = key in curRec && curRec[key] !== undefined;
    const hasTgt = key in tgtRec && tgtRec[key] !== undefined;
    if (hasTgt) {
      if (!hasCur || curRec[key] !== tgtRec[key]) {
        edits.push({ path: [key], value: tgtRec[key] });
      }
    } else if (hasCur) {
      edits.push({ path: [key], value: REMOVE });
    }
  }

  for (const tag of Object.keys(currentPart.tags)) {
    if (!targetPart.tags[tag]) {
      edits.push({ path: ['tags', tag], value: REMOVE });
    }
  }
  for (const tag of Object.keys(targetPart.tags)) {
    if (!currentPart.tags[tag]) {
      edits.push({ path: ['tags', tag], value: true });
    }
  }

  for (const rowId of Object.keys(currentPart.connects)) {
    if (!(rowId in targetPart.connects)) {
      edits.push({ path: ['connects', rowId], value: REMOVE });
    }
  }
  for (const [rowId, tgtRow] of Object.entries(targetPart.connects)) {
    const curRow = currentPart.connects[rowId];
    if (!curRow) {
      edits.push({ path: ['connects', rowId], value: structuredClone(tgtRow) });
      continue;
    }
    for (const field of CONNECT_ROW_FIELDS) {
      if ((curRow as ConnectRow)[field] !== (tgtRow as ConnectRow)[field]) {
        edits.push({ path: ['connects', rowId, field], value: tgtRow[field] });
      }
    }
  }

  return edits;
}

/** ごみ箱から復帰するときに上書きした項目も戻す。 */
export function trashRestoredPart(change: Extract<Change, { t: 'restore' }>): Change {
  const { part, edits } = change;
  if (!edits?.length) return { t: 'trash', id: part.id };
  return { t: 'trash', id: part.id, edits: diffParts(applyEdits(part, edits), part) };
}

function compareEntries(a: DiffHistoryEntry, b: DiffHistoryEntry): number {
  if (a.seq !== b.seq) return a.seq - b.seq;
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export function reconstructContentAt(
  current: SpaceContent,
  entries: readonly DiffHistoryEntry[],
  target: RewindTarget,
): { readonly content: SpaceContent; readonly skipped: string[]; readonly rewoundCount: number } {
  const ordered = [...entries].sort(compareEntries);
  let stopExclusive = 0;

  if (target.kind === 'after') {
    const idx = ordered.findIndex((e) => e.id === target.entryId);
    if (idx < 0) {
      throw new Error('指定された履歴が見つかりません。');
    }
    stopExclusive = idx + 1;
  }

  let state = current;
  const skipped: string[] = [];
  let rewoundCount = 0;

  for (let i = ordered.length - 1; i >= stopExclusive; i--) {
    const entry = ordered[i]!;
    rewoundCount += 1;
    for (const c of entry.inverse) {
      if (c.t === 'update') {
        const existing = state.parts.get(c.id);
        if (!existing) {
          skipped.push(`${c.id}: パーツが見つからないためスキップしました`);
          continue;
        }
        const nextPart = applyEdits(existing, c.edits);
        const parsed = partShapeSchema.safeParse(nextPart);
        if (!parsed.success) {
          skipped.push(`${c.id}: 競合により変更を適用できませんでした`);
          continue;
        }
      }
      state = applyChanges(state, [c]);
    }
  }

  return { content: state, skipped, rewoundCount };
}

export function diffSpaceContent(
  current: SpaceContent,
  target: SpaceContent,
  options: { readonly trashedIds: ReadonlySet<string>; readonly canRename: boolean }
    | { readonly restoreVersion: true; readonly trash: ReadonlyMap<string, Part> },
): { readonly changes: Change[]; readonly skipped: string[] } {
  const changes: Change[] = [];
  const skipped: string[] = [];

  for (const [id, curPart] of current.parts) {
    const tgtPart = target.parts.get(id);
    if (!tgtPart) {
      changes.push({ t: 'trash', id });
      continue;
    }
    const edits = diffParts(curPart, tgtPart);
    if (edits.length > 0) {
      changes.push({ t: 'update', id, edits });
    }
  }

  for (const [id, tgtPart] of target.parts) {
    if (current.parts.has(id)) continue;
    if ('restoreVersion' in options) {
      const trashed = options.trash.get(id);
      changes.push(trashed
        ? { t: 'restore', part: structuredClone(trashed), edits: diffParts(trashed, tgtPart) }
        : { t: 'create', part: structuredClone(tgtPart) });
    } else if (options.trashedIds.has(id)) {
      changes.push({ t: 'restore', part: structuredClone(tgtPart) });
    } else {
      skipped.push(`${id}: 完全削除済み`);
    }
  }

  for (const ch of Object.keys(current.memos)) {
    const tgtText = target.memos[ch];
    if (tgtText === undefined || (!('restoreVersion' in options) && tgtText === '')) {
      changes.push({ t: 'memo', ch, text: null });
    }
  }
  for (const [ch, tgtText] of Object.entries(target.memos)) {
    if (('restoreVersion' in options || tgtText !== '') && current.memos[ch] !== tgtText) {
      changes.push({ t: 'memo', ch, text: tgtText });
    }
  }

  if (!('restoreVersion' in options) && current.name !== target.name) {
    if (options.canRename) {
      changes.push({ t: 'rename', name: target.name });
    } else {
      skipped.push('name');
    }
  }

  return { changes, skipped };
}

function partNameOf(content: SpaceContent, id: string): string {
  const name = content.parts.get(id)?.name.trim();
  return name ? name : id;
}

export function summarizeChanges(
  before: SpaceContent,
  changes: readonly Change[],
  command?: Command,
): string {
  if (command) {
    switch (command.type) {
      case 'addPart':
        return `パーツを追加: ${command.part.name.trim() || '無題'}`;
      case 'editPart':
        return `パーツを編集: ${partNameOf(before, command.id)}`;
      case 'changeCubeType':
        return `種別を変更: ${partNameOf(before, command.id)}`;
      case 'movePart':
        return `パーツを移動: ${partNameOf(before, command.id)}`;
      case 'moveParts':
        return `パーツを移動 (${changes.length}件)`;
      case 'reorderPart':
        return `パーツの順序を変更: ${partNameOf(before, command.id)}`;
      case 'deletePart':
        return `パーツを削除: ${partNameOf(before, command.id)}`;
      case 'restorePart':
        return `ごみ箱から復元: ${command.part.name.trim() || command.part.id}`;
      case 'purgePart':
      case 'emptyTrash':
        return 'ごみ箱から完全削除';
      case 'duplicatePart':
        return `パーツを複製: ${partNameOf(before, command.id)}`;
      case 'bulkDelete':
        return `パーツを一括削除 (${changes.length}件)`;
      case 'bulkAddTag':
        return `タグを追加: ${command.tag}`;
      case 'bulkRemoveTag':
        return `タグを削除: ${command.tag}`;
      case 'connectParts':
        return 'パーツを接続';
      case 'applyChannelPlan':
        return 'チャンネルを一括変更';
      case 'shiftChannels':
        return 'チャンネルをシフト';
      case 'replaceChannel':
        return `CH ${formatChannel(command.from)} を CH ${formatChannel(command.to)} に置換`;
      case 'autoLayout':
        return `自動整列 (${changes.length}件)`;
      case 'applyTemplate':
        return `テンプレートを適用（パーツ ${command.template.parts.length} 個）`;
      case 'importParts':
        return `パーツを取り込み (${command.parts.length}件)`;
      case 'setMemo':
        return command.text === null || command.text === ''
          ? `CH ${formatChannel(command.ch)} のメモを削除`
          : `CH ${formatChannel(command.ch)} のメモを更新`;
      case 'renameSpace':
        return `スペース名を変更: ${command.name}`;
    }
  }

  if (changes.length === 1) {
    const c = changes[0]!;
    switch (c.t) {
      case 'create':
        return `パーツを追加: ${c.part.name.trim() || c.part.id}`;
      case 'update':
        return `パーツを編集: ${partNameOf(before, c.id)}`;
      case 'trash':
        return `パーツを削除: ${partNameOf(before, c.id)}`;
      case 'restore':
        return `パーツを復元: ${c.part.name.trim() || c.part.id}`;
      case 'purge':
        return 'ごみ箱から完全削除';
      case 'memo':
        return c.text === null ? `CH ${c.ch} のメモを削除` : `CH ${c.ch} のメモを更新`;
      case 'rename':
        return `スペース名を変更: ${c.name}`;
    }
  }
  return `スペースを更新 (${changes.length}件の変更)`;
}

export const historyKeyPrefix = (spaceId: string) => `history/${spaceId}/`;
export const historyKey = (spaceId: string, seq: number, entryId: string) =>
  `history/${spaceId}/${String(seq).padStart(10, '0')}_${entryId}`;

const VALID_ORIGINS = new Set<DiffEntryOrigin>(['edit', 'undo', 'redo', 'rewind']);

function serializeEntry(entry: DiffHistoryEntry): Record<string, unknown> {
  return {
    id: entry.id,
    spaceId: entry.spaceId,
    source: entry.source,
    timestamp: entry.timestamp,
    seq: entry.seq,
    origin: entry.origin,
    summary: entry.summary,
    changes: serializeChanges(entry.changes),
    inverse: serializeChanges(entry.inverse),
  };
}

function parseEntryRecord(raw: string, expectedSpaceId?: string): DiffHistoryEntry {
  const envelope = JSON.parse(raw) as { schema?: unknown; value?: unknown };
  if (envelope?.schema !== DIFF_HISTORY_SCHEMA_VERSION) {
    throw new Error(`知らない差分履歴形式です (schema=${String(envelope?.schema)})`);
  }
  const v = envelope.value;
  if (!isPlainObject(v)) throw new Error('差分履歴レコードがオブジェクトではありません。');
  if (typeof v.id !== 'string' || v.id === '') throw new Error('id が不正です。');
  if (typeof v.spaceId !== 'string' || v.spaceId === '') throw new Error('spaceId が不正です。');
  if (expectedSpaceId !== undefined && v.spaceId !== expectedSpaceId) {
    throw new Error('spaceId が一致しません。');
  }
  if (v.source !== 'guest' && v.source !== 'cloud') throw new Error('source が不正です。');
  if (typeof v.timestamp !== 'number' || !Number.isFinite(v.timestamp)) {
    throw new Error('timestamp が不正です。');
  }
  if (typeof v.seq !== 'number' || !Number.isInteger(v.seq) || v.seq < 0) {
    throw new Error('seq が不正です。');
  }
  if (typeof v.origin !== 'string' || !VALID_ORIGINS.has(v.origin as DiffEntryOrigin)) {
    throw new Error('origin が不正です。');
  }
  if (typeof v.summary !== 'string') throw new Error('summary が不正です。');

  return {
    id: v.id,
    spaceId: v.spaceId,
    source: v.source,
    timestamp: v.timestamp,
    seq: v.seq,
    origin: v.origin as DiffEntryOrigin,
    summary: v.summary,
    changes: deserializeChanges(v.changes),
    inverse: deserializeChanges(v.inverse),
  };
}

export class LocalDiffHistoryStore implements DiffHistoryStorage {
  private readonly kv: KeyValueStore;
  private readonly damaged = new Set<string>();

  constructor(kv: KeyValueStore) {
    this.kv = kv;
  }

  async list(spaceId: string, now = Date.now()): Promise<DiffHistoryEntry[]> {
    const prefix = historyKeyPrefix(spaceId);
    const keys = (await this.kv.keys()).filter((k) => k.startsWith(prefix));
    const entries: DiffHistoryEntry[] = [];

    for (const key of keys) {
      if (this.damaged.has(key)) continue;
      const raw = await this.kv.get(key);
      if (raw === undefined) continue;
      try {
        const entry = parseEntryRecord(raw, spaceId);
        if (isHistoryExpired(entry.timestamp, now)) {
          await this.kv.delete(key);
        } else {
          entries.push(entry);
        }
      } catch {
        this.damaged.add(key);
        await this.kv.set(quarantineKey(key), raw).catch(() => undefined);
      }
    }

    entries.sort(compareEntries);
    return entries;
  }

  async append(entry: DiffHistoryEntry, now = Date.now()): Promise<void> {
    if (!isHistoryExpired(entry.timestamp, now)) {
      const key = historyKey(entry.spaceId, entry.seq, entry.id);
      await this.kv.set(
        key,
        JSON.stringify({ schema: DIFF_HISTORY_SCHEMA_VERSION, value: serializeEntry(entry) }),
      );
    }
    await this.pruneExpired(entry.spaceId, now);
  }

  async pruneExpired(spaceId?: string, now = Date.now()): Promise<number> {
    const prefix = spaceId ? historyKeyPrefix(spaceId) : 'history/';
    const keys = (await this.kv.keys()).filter((k) => k.startsWith(prefix));
    let deleted = 0;

    for (const key of keys) {
      if (this.damaged.has(key)) continue;
      const raw = await this.kv.get(key);
      if (raw === undefined) continue;
      try {
        const entry = parseEntryRecord(raw, spaceId);
        if (isHistoryExpired(entry.timestamp, now)) {
          await this.kv.delete(key);
          deleted += 1;
        }
      } catch {
        this.damaged.add(key);
        await this.kv.set(quarantineKey(key), raw).catch(() => undefined);
      }
    }
    return deleted;
  }

  async removeSpace(spaceId: string): Promise<void> {
    const prefix = historyKeyPrefix(spaceId);
    const keys = (await this.kv.keys()).filter((k) => k.startsWith(prefix));
    for (const key of keys) {
      this.damaged.delete(key);
      await this.kv.delete(key);
    }
  }

  async clearBySource(source: DiffHistorySource): Promise<void> {
    const keys = (await this.kv.keys()).filter((k) => k.startsWith('history/'));
    for (const key of keys) {
      if (this.damaged.has(key)) continue;
      const raw = await this.kv.get(key);
      if (raw === undefined) continue;
      try {
        const entry = parseEntryRecord(raw);
        if (entry.source === source) {
          await this.kv.delete(key);
        }
      } catch {
        // 破損データは退避対象のため削除しない。
      }
    }
  }
}
