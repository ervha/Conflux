// ゲスト（端末内）用の SpaceHandle 実装（評価ドキュメント 3.6・P11）。
// クラウドとまったく同じ Change・SpaceHandle の境界を通す。
import { checkPart, type PartIssue } from '@/domain';
import { applyChanges, applyEdits, type Change } from '../changes';
import type { CheckStorage } from '../checks';
import { sanitizeChecks } from '../checks';
import type { SpaceHandle, SyncMeta } from '../handle';
import {
  DEFAULT_SPACE_NAME,
  EMPTY_CONTENT,
  isExpired,
  type CheckMap,
  type PartMeta,
  type Role,
  type SpaceContent,
  type TrashedPart,
} from '../model';
import type { WriteStats } from '../writeQueue';
import type { GuestStore } from './localStore';

export interface GuestSpaceOptions {
  readonly createIfMissing?: boolean;
  readonly defaultName?: string;
}

export function createGuestCheckStorage(store: GuestStore, spaceId: string): CheckStorage {
  return {
    load: () => store.loadChecks(spaceId),
    save: (next: CheckMap) => store.saveChecks(spaceId, sanitizeChecks(next)),
  };
}

export function openGuestSpace(store: GuestStore, spaceId: string, options: GuestSpaceOptions = {}): SpaceHandle {
  let state: SpaceContent = EMPTY_CONTENT;
  const trashMap = new Map<string, TrashedPart>();
  const issuesByPart = new Map<string, readonly PartIssue[]>();
  const malformedByPart = new Map<string, readonly PartIssue[]>();
  const listeners = new Set<() => void>();
  let fatalError: unknown | null = null;
  let closed = false;
  let writeChain = Promise.resolve();

  const notify = () => {
    for (const l of listeners) l();
  };

  const refreshIssuesFor = (partId: string) => {
    const part = state.parts.get(partId);
    if (!part) {
      issuesByPart.delete(partId);
      return;
    }
    const checked = checkPart(part);
    if (checked.ok) issuesByPart.delete(partId);
    else issuesByPart.set(partId, checked.issues);
  };

  const ready = (async () => {
    try {
      const data = await store.load();
      if (closed) return;
      for (const { key, reason } of data.problems) {
        const [kind, sid, partId] = key.split('/');
        if (kind === 'part' && sid === spaceId && partId) {
          malformedByPart.set(partId, [{ path: [], message: reason, rule: undefined }]);
        }
      }
      const found = data.spaces.find((s) => s.id === spaceId);
      if (!found) {
        if (!options.createIfMissing) {
          throw new Error('スペースが見つかりません。');
        }
        const name = options.defaultName ?? DEFAULT_SPACE_NAME;
        state = { name, parts: new Map(), memos: {} };
        await store.saveSpaceMeta(spaceId, name, {});
      } else {
        state = { name: found.name, parts: new Map(found.parts), memos: { ...found.memos } };
        for (const t of found.trash) trashMap.set(t.part.id, t);
        for (const id of state.parts.keys()) refreshIssuesFor(id);
      }
      notify();
    } catch (error) {
      fatalError = error;
      notify();
      throw error;
    }
  })();
  ready.catch(() => undefined);

  const apply = (changes: readonly Change[]): { stats: WriteStats; done: Promise<void> } => {
    if (changes.length === 0) return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    const now = Date.now();
    for (const change of changes) {
      if (change.t !== 'restore') continue;
      const item = trashMap.get(change.part.id);
      if (!item || isExpired(item.deletedAt, now)) {
        return {
          stats: { docWrites: 0, commits: 0 },
          done: Promise.reject(new Error('このパーツはごみ箱にないか、保持期限を過ぎています。')),
        };
      }
    }
    const prevState = state;
    const prevTrash = new Map(trashMap);
    const nextState = applyChanges(prevState, changes);
    const touchedDocs = new Set<string>();
    const persistOps: (() => Promise<void>)[] = [];
    let touchSpaceDoc = false;

    for (const c of changes) {
      switch (c.t) {
        case 'create': {
          touchedDocs.add(`part:${c.part.id}`);
          if (c.trashed) {
            const trashed = { part: structuredClone(c.part), deletedAt: now };
            trashMap.set(c.part.id, trashed);
            persistOps.push(() => store.savePart(spaceId, trashed.part, trashed.deletedAt));
          } else {
            trashMap.delete(c.part.id);
            const created = nextState.parts.get(c.part.id)!;
            persistOps.push(() => store.savePart(spaceId, created, null));
          }
          break;
        }
        case 'update': {
          const updated = nextState.parts.get(c.id);
          if (!updated) break;
          touchedDocs.add(`part:${c.id}`);
          persistOps.push(() => store.savePart(spaceId, updated, null));
          break;
        }
        case 'trash': {
          const existing = prevState.parts.get(c.id);
          if (!existing) break;
          const trashedPart = c.edits?.length ? applyEdits(existing, c.edits) : structuredClone(existing);
          const trashed = { part: trashedPart, deletedAt: now };
          trashMap.set(c.id, trashed);
          touchedDocs.add(`part:${c.id}`);
          persistOps.push(() => store.savePart(spaceId, trashed.part, trashed.deletedAt));
          break;
        }
        case 'restore': {
          trashMap.delete(c.part.id);
          const restored = nextState.parts.get(c.part.id)!;
          touchedDocs.add(`part:${c.part.id}`);
          persistOps.push(() => store.savePart(spaceId, restored, null));
          break;
        }
        case 'purge': {
          trashMap.delete(c.id);
          touchedDocs.add(`part:${c.id}`);
          persistOps.push(() => store.deletePartRecord(spaceId, c.id));
          break;
        }
        case 'memo':
        case 'rename':
          touchSpaceDoc = true;
          touchedDocs.add('space');
          break;
      }
    }

    if (touchSpaceDoc) {
      persistOps.push(() => store.saveSpaceMeta(spaceId, nextState.name, nextState.memos));
    }

    state = nextState;
    for (const c of changes) {
      if (c.t === 'create' || c.t === 'restore') refreshIssuesFor(c.part.id);
      else if (c.t === 'update' || c.t === 'trash' || c.t === 'purge') refreshIssuesFor(c.id);
    }
    notify();

    const run = writeChain.then(async () => {
      try {
        for (const op of persistOps) await op();
      } catch (error) {
        // 破損エントリへの書込拒否などで失敗したら状態を戻してエラーを伝える。
        state = prevState;
        trashMap.clear();
        for (const [k, v] of prevTrash) trashMap.set(k, v);
        issuesByPart.clear();
        for (const id of state.parts.keys()) refreshIssuesFor(id);
        notify();
        throw error;
      }
    });
    writeChain = run.catch(() => undefined);

    return {
      stats: { docWrites: touchedDocs.size, commits: persistOps.length > 0 ? 1 : 0 },
      done: run,
    };
  };

  async function purgeExpiredTrash(now = Date.now()): Promise<string[]> {
    await ready;
    const expired: string[] = [];
    for (const [id, item] of trashMap) {
      if (isExpired(item.deletedAt, now)) expired.push(id);
    }
    for (const id of expired) {
      trashMap.delete(id);
      await store.deletePartRecord(spaceId, id);
    }
    if (expired.length > 0) notify();
    return expired;
  }

  return {
    spaceId,
    source: 'guest',
    ready,
    localReady: ready,
    state: () => state,
    role: (): Role => 'owner',
    meta: (): SyncMeta => ({ hasPendingWrites: false, fromCache: false, fatalError }),
    partMeta: (): PartMeta | undefined => undefined,
    partIssues: () => issuesByPart,
    malformedParts: () => malformedByPart,
    apply,
    async listTrash(now = Date.now()) {
      await purgeExpiredTrash(now);
      return [...trashMap.values()].sort((a, b) => b.deletedAt - a.deletedAt);
    },
    purgeExpiredTrash,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      closed = true;
      listeners.clear();
    },
  };
}
