// 未ログイン（ゲスト）のデータを端末内に置く層。
// ブラウザでは IndexedDB を想定するが、ここでは保存先を差し替えられる形にして、メモリで検証する。
//
// 現行との違い（#31「読み込みに失敗すると空になり、次の保存で上書きされる」）:
//   - スペースとパーツを別々のキーに保存し、1件の破損が全体に広がらないようにする
//   - 読めないキーは上書きも削除もしない。原文を別のキーに退避する
//   - 保存先そのものが読めない場合は、空として扱わず、失敗にする
import type { Part, SpaceState } from '../model.ts';

export interface KeyValueStore {
  keys(): Promise<string[]>;
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export class MemoryStore implements KeyValueStore {
  readonly data = new Map<string, string>();
  async keys() {
    return [...this.data.keys()];
  }
  async get(key: string) {
    return this.data.get(key);
  }
  async set(key: string, value: string) {
    this.data.set(key, value);
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}

export const SCHEMA_VERSION = 1;
export const DEFAULT_SPACE_NAME = 'スペース1';

export interface GuestSpace extends SpaceState {
  id: string;
}

export interface Problem {
  key: string;
  reason: string;
}

export interface GuestData {
  spaces: GuestSpace[];
  problems: Problem[];
}

const spaceKey = (sid: string) => `space/${sid}`;
const partKey = (sid: string, pid: string) => `part/${sid}/${pid}`;

function parse(raw: string): any {
  const record = JSON.parse(raw);
  if (record?.schema !== SCHEMA_VERSION) throw new Error(`unknown schema ${record?.schema}`);
  return record.value;
}

const isPart = (v: any): v is Part =>
  typeof v?.id === 'string' && typeof v.name === 'string' && typeof v.x === 'number' &&
  typeof v.y === 'number' && typeof v.order === 'number' && typeof v.connects === 'object' && v.connects !== null;

export class GuestStore {
  private readonly damaged = new Set<string>();
  private loaded = false;
  private readonly kv: KeyValueStore;

  constructor(kv: KeyValueStore) {
    this.kv = kv;
  }

  /** 保存先が読めない場合は例外を投げる。読めるまで、保存はできない。 */
  async load(): Promise<GuestData> {
    this.loaded = false;
    this.damaged.clear();
    const keys = await this.kv.keys();
    const spaces = new Map<string, GuestSpace>();
    const parts: { sid: string; part: Part }[] = [];
    const problems: Problem[] = [];
    for (const key of keys) {
      const [kind, sid, pid] = key.split('/');
      if (kind !== 'space' && kind !== 'part') continue;
      const raw = await this.kv.get(key);
      try {
        const value = parse(raw!);
        if (kind === 'space') {
          if (typeof value?.name !== 'string' || typeof value.memos !== 'object') throw new Error('invalid space');
          spaces.set(sid!, { id: sid!, name: value.name, memos: value.memos, parts: new Map() });
        } else {
          if (!isPart(value) || value.id !== pid) throw new Error('invalid part');
          parts.push({ sid: sid!, part: value });
        }
      } catch (error) {
        this.damaged.add(key);
        problems.push({ key, reason: (error as Error).message });
        if (raw !== undefined) await this.kv.set(`quarantine/${key}`, raw);
      }
    }
    for (const { sid, part } of parts) {
      const space = spaces.get(sid);
      if (space) space.parts.set(part.id, part);
      else if (!this.damaged.has(spaceKey(sid))) problems.push({ key: partKey(sid, part.id), reason: 'no space record' });
    }
    this.loaded = true;
    return { spaces: [...spaces.values()], problems };
  }

  private async write(key: string, value: unknown) {
    if (!this.loaded) throw new Error('guest store is not loaded; refusing to write');
    if (this.damaged.has(key)) throw new Error(`refusing to overwrite unreadable entry ${key}`);
    if (value === undefined) await this.kv.delete(key);
    else await this.kv.set(key, JSON.stringify({ schema: SCHEMA_VERSION, value }));
  }

  saveSpace(space: GuestSpace) {
    return this.write(spaceKey(space.id), { name: space.name, memos: space.memos });
  }

  savePart(sid: string, part: Part) {
    return this.write(partKey(sid, part.id), part);
  }

  deletePart(sid: string, pid: string) {
    return this.write(partKey(sid, pid), undefined);
  }

  async saveAll(space: GuestSpace) {
    await this.saveSpace(space);
    for (const part of space.parts.values()) await this.savePart(space.id, part);
  }

  /** 読めないパーツが残るスペースは消さない（その原文を失わないため）。 */
  async removeSpace(sid: string): Promise<boolean> {
    if ([...this.damaged].some((key) => key.split('/')[1] === sid)) return false;
    for (const key of await this.kv.keys()) {
      if (key === spaceKey(sid) || key.startsWith(`part/${sid}/`)) await this.write(key, undefined);
    }
    return true;
  }
}

/** 起動しただけで作られる、中身のないスペース。取り込みの対象にしない。 */
export function isPristine(space: GuestSpace): boolean {
  return space.name === DEFAULT_SPACE_NAME && space.parts.size === 0 && Object.keys(space.memos).length === 0;
}
