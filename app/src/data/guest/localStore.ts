// 未ログイン（ゲスト）のデータを端末内に保存する層（評価ドキュメント P11・3.6・#31-7）。
// スペース・パーツ・配線チェックを別々のキーに保存し、1件の破損が全体に広がらないようにする。
// 読めない項目は上書きも削除もせず quarantine/ に原文を退避し、保存先そのものが読めなければ失敗にする。
import { savedPartShapeSchema, type Part } from '@/domain';
import {
  DEFAULT_SPACE_NAME,
  isExpired,
  sanitizeChecks,
  type CheckMap,
  type MemoMap,
  type SpaceContent,
  type TrashedPart,
} from '../model';

export interface KeyValueStore {
  keys(): Promise<string[]>;
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface MutableKeyValueStore extends KeyValueStore {
  mutate(key: string, update: (current: string | undefined) => string): Promise<void>;
  deleteIf(key: string, expected: string): Promise<boolean>;
}

export class MemoryStore implements MutableKeyValueStore {
  readonly data = new Map<string, string>();

  async keys(): Promise<string[]> {
    return [...this.data.keys()];
  }

  async get(key: string): Promise<string | undefined> {
    return this.data.get(key);
  }

  async set(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }

  async mutate(key: string, update: (current: string | undefined) => string): Promise<void> {
    this.data.set(key, update(this.data.get(key)));
  }

  async deleteIf(key: string, expected: string): Promise<boolean> {
    if (this.data.get(key) !== expected) return false;
    return this.data.delete(key);
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }
}

export const SCHEMA_VERSION = 1;

export interface GuestSpace extends SpaceContent {
  readonly id: string;
  readonly trash: readonly TrashedPart[];
  readonly checks: CheckMap;
}

export interface Problem {
  readonly key: string;
  readonly reason: string;
}

export interface GuestData {
  readonly spaces: GuestSpace[];
  readonly problems: Problem[];
}

export const spaceKey = (sid: string) => `space/${sid}`;
export const partKey = (sid: string, pid: string) => `part/${sid}/${pid}`;
export const checksKey = (sid: string) => `checks/${sid}`;
export const quarantineKey = (key: string) => `quarantine/${key}`;

function parseEnvelope(raw: string): unknown {
  const record = JSON.parse(raw) as { schema?: unknown; value?: unknown };
  if (record?.schema !== SCHEMA_VERSION) {
    throw new Error(`知らない保存形式です (schema=${String(record?.schema)})`);
  }
  return record.value;
}

function sanitizeMemos(raw: unknown): MemoMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('メモの形式が不正です。');
  }
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') result[k] = v;
  }
  return result;
}

interface MutableSpaceEntry {
  readonly id: string;
  readonly name: string;
  readonly memos: MemoMap;
  readonly parts: Map<string, Part>;
  readonly trash: TrashedPart[];
  checks: CheckMap;
}

export class GuestStore {
  private readonly damaged = new Set<string>();
  private loaded = false;
  private readonly kv: KeyValueStore;

  constructor(kv: KeyValueStore) {
    this.kv = kv;
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  hasDamaged(sid?: string): boolean {
    if (!sid) return this.damaged.size > 0;
    return [...this.damaged].some((key) => key.split('/')[1] === sid);
  }

  /**
   * 端末内のデータをすべて読み込む。
   * 保存先自体が読めない場合は例外を投げ、空として扱わない（#31-7）。
   */
  async load(now = Date.now()): Promise<GuestData> {
    this.loaded = false;
    this.damaged.clear();

    const keys = await this.kv.keys();
    const spaces = new Map<string, MutableSpaceEntry>();
    const rawParts: { key: string; sid: string; part: Part; deletedAt: number | null }[] = [];
    const rawChecks: { key: string; sid: string; checked: CheckMap }[] = [];
    const problems: Problem[] = [];

    for (const key of keys) {
      if (key.startsWith('quarantine/')) continue;
      const segments = key.split('/');
      const kind = segments[0];
      const sid = segments[1];
      const pid = segments[2];
      if (!sid) continue;
      if (kind !== 'space' && kind !== 'part' && kind !== 'checks') continue;
      if (kind === 'part' && !pid) continue;

      const raw = await this.kv.get(key);
      try {
        if (raw === undefined) throw new Error('値がありません。');
        const value = parseEnvelope(raw) as Record<string, unknown>;
        if (!value || typeof value !== 'object') throw new Error('レコードがオブジェクトではありません。');

        if (kind === 'space') {
          if (typeof value.name !== 'string') throw new Error('スペース名が文字列ではありません。');
          const memos = sanitizeMemos(value.memos);
          spaces.set(sid, { id: sid, name: value.name, memos, parts: new Map(), trash: [], checks: {} });
        } else if (kind === 'part') {
          const deletedAtRaw = value.deletedAt;
          let deletedAt: number | null = null;
          if (deletedAtRaw !== null && deletedAtRaw !== undefined) {
            if (typeof deletedAtRaw !== 'number' || !Number.isFinite(deletedAtRaw)) {
              throw new Error('deletedAt が数値ではありません。');
            }
            deletedAt = deletedAtRaw;
          }
          const rawPart = value.part as Record<string, unknown> | undefined;
          if (!rawPart || typeof rawPart !== 'object') throw new Error('パーツ本体がありません。');
          if (rawPart.id !== undefined && rawPart.id !== pid) throw new Error('パーツ ID が一致しません。');
          const parsed = savedPartShapeSchema.safeParse({ ...rawPart, id: pid, spaceId: sid });
          if (!parsed.success) {
            throw new Error(parsed.error.issues[0]?.message ?? 'パーツの形式が不正です。');
          }
          rawParts.push({ key, sid, part: parsed.data, deletedAt });
        } else {
          if (!value.checked || typeof value.checked !== 'object' || Array.isArray(value.checked)) {
            throw new Error('配線チェックの形式が不正です。');
          }
          rawChecks.push({ key, sid, checked: sanitizeChecks(value.checked) });
        }
      } catch (error) {
        this.damaged.add(key);
        problems.push({ key, reason: error instanceof Error ? error.message : String(error) });
        if (raw !== undefined) {
          await this.kv.set(quarantineKey(key), raw).catch(() => undefined);
        }
      }
    }

    const expiredKeys: string[] = [];
    for (const item of rawParts) {
      const space = spaces.get(item.sid);
      if (!space) {
        if (!this.damaged.has(spaceKey(item.sid))) {
          problems.push({ key: item.key, reason: '対応するスペースがありません。' });
        }
        continue;
      }
      if (item.deletedAt !== null) {
        if (isExpired(item.deletedAt, now)) {
          expiredKeys.push(item.key);
        } else {
          space.trash.push({ part: item.part, deletedAt: item.deletedAt });
        }
      } else {
        space.parts.set(item.part.id, item.part);
      }
    }

    for (const item of rawChecks) {
      const space = spaces.get(item.sid);
      if (space) {
        space.checks = item.checked;
      } else if (!this.damaged.has(spaceKey(item.sid))) {
        problems.push({ key: item.key, reason: '対応するスペースがありません。' });
      }
    }

    this.loaded = true;

    // 保持期間（30日）を過ぎたごみ箱パーツは自動で削除する（J2）。
    for (const key of expiredKeys) {
      await this.write(key, undefined);
    }

    return { spaces: [...spaces.values()], problems };
  }

  private async write(key: string, value: unknown): Promise<void> {
    if (!this.loaded) throw new Error('ゲスト保存先が読み込まれていないため書き込みを拒否します。');
    if (this.damaged.has(key)) throw new Error(`破損したキーは上書きしません: ${key}`);
    if (value === undefined) await this.kv.delete(key);
    else await this.kv.set(key, JSON.stringify({ schema: SCHEMA_VERSION, value }));
  }

  saveSpaceMeta(sid: string, name: string, memos: MemoMap): Promise<void> {
    return this.write(spaceKey(sid), { name, memos });
  }

  savePart(sid: string, part: Part, deletedAt: number | null = null): Promise<void> {
    return this.write(partKey(sid, part.id), { part, deletedAt });
  }

  deletePartRecord(sid: string, pid: string): Promise<void> {
    return this.write(partKey(sid, pid), undefined);
  }

  saveChecks(sid: string, checked: CheckMap): Promise<void> {
    return this.write(checksKey(sid), { checked });
  }

  async loadChecks(sid: string): Promise<CheckMap> {
    if (!this.loaded) throw new Error('ゲスト保存先が読み込まれていません。');
    const key = checksKey(sid);
    if (this.damaged.has(key)) throw new Error(`破損したキーは読めません: ${key}`);
    const raw = await this.kv.get(key);
    if (raw === undefined) return {};
    const value = parseEnvelope(raw) as { checked?: unknown };
    return sanitizeChecks(value?.checked);
  }

  async saveAll(space: GuestSpace): Promise<void> {
    await this.saveSpaceMeta(space.id, space.name, space.memos);
    for (const part of space.parts.values()) {
      await this.savePart(space.id, part, null);
    }
    for (const trashed of space.trash) {
      await this.savePart(space.id, trashed.part, trashed.deletedAt);
    }
    if (Object.keys(space.checks).length > 0) {
      await this.saveChecks(space.id, space.checks);
    }
  }

  /** 読めない項目が残るスペースは消さない（原文を失わないため）。 */
  async removeSpace(sid: string): Promise<boolean> {
    if (!this.loaded) throw new Error('ゲスト保存先が読み込まれていません。');
    if (this.hasDamaged(sid)) return false;
    for (const key of await this.kv.keys()) {
      if (
        key === spaceKey(sid) ||
        key === checksKey(sid) ||
        key.startsWith(`part/${sid}/`) ||
        key.startsWith(`history/${sid}/`)
      ) {
        await this.write(key, undefined);
      }
    }
    return true;
  }
}

/** 起動直後に作られる中身のないスペースか。取り込みの候補にしない（#31-2）。 */
export function isPristine(space: GuestSpace): boolean {
  return (
    space.name === DEFAULT_SPACE_NAME &&
    space.parts.size === 0 &&
    space.trash.length === 0 &&
    Object.keys(space.memos).length === 0 &&
    Object.keys(space.checks).length === 0
  );
}
