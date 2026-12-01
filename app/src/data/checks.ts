// P09・J7: 配線チェックリストの保存・同期。
// スペース ID・パーツ ID・行 ID をキーにし、spaces/{sid}/data/checks にスペース参加者間で共有保存する。
// 変更権限はオーナー・編集者のみ（閲覧者は読み取り専用）。
import {
  FieldPath,
  deleteField,
  getDocFromServer,
  increment,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { checkKey, type CheckMap } from './model';
import { checksDocRef } from './sharing';
import { DEFAULT_WRITE_POLICY, type QueuePolicy } from './writeQueue';

export interface CheckStorage {
  load(): Promise<CheckMap>;
  save(next: CheckMap, changedKeys: readonly string[]): Promise<void>;
  subscribe?(onUpdate: (next: CheckMap) => void): () => void;
}

export function sanitizeChecks(raw: unknown): CheckMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, true> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === true) result[key] = true;
  }
  return result;
}

export function createFirestoreCheckStorage(db: Firestore, uid: string, spaceId: string): CheckStorage {
  const ref = checksDocRef(db, spaceId);
  let docExists = false;

  return {
    async load() {
      const snap = await getDocFromServer(ref);
      docExists = snap.exists();
      return docExists ? sanitizeChecks(snap.data()?.checked) : {};
    },
    async save(next, changedKeys) {
      if (!docExists) {
        await setDoc(ref, {
          checked: sanitizeChecks(next),
          rev: 1,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
        docExists = true;
        return;
      }
      if (changedKeys.length === 0) return;
      const pairs: unknown[] = [];
      for (const key of changedKeys) {
        pairs.push(new FieldPath('checked', key), next[key] ? true : deleteField());
      }
      pairs.push(
        new FieldPath('rev'),
        increment(1),
        new FieldPath('updatedBy'),
        uid,
        new FieldPath('updatedAt'),
        serverTimestamp(),
      );
      const [first, value, ...more] = pairs as [FieldPath, unknown, ...unknown[]];
      await updateDoc(ref, first, value, ...more);
    },
    subscribe(onUpdate) {
      const stop: Unsubscribe = onSnapshot(ref, (snap) => {
        docExists = snap.exists();
        // ローカルの楽観書き込み（hasPendingWrites）で remote を上書きすると、拒否時の巻き戻しが遅れる。
        if (snap.metadata.hasPendingWrites) return;
        onUpdate(docExists ? sanitizeChecks(snap.data()?.checked) : {});
      });
      return stop;
    },
  };
}

export interface ChecklistControllerOptions {
  readonly policy?: QueuePolicy;
  readonly onError?: (error: unknown) => void;
  readonly canEdit?: () => boolean;
}

interface InFlightCheckBatch {
  readonly changes: ReadonlyMap<string, boolean>;
}

export class ChecklistController {
  private readonly storage: CheckStorage;
  private readonly policy: QueuePolicy;
  private readonly onError: (error: unknown) => void;
  private readonly canEdit?: () => boolean;
  private readonly listeners = new Set<() => void>();
  private readonly pendingEdits = new Map<string, boolean>();
  private readonly inFlightBatches: InFlightCheckBatch[] = [];
  private checked: Record<string, true> = {};
  private remote: CheckMap = {};
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstAt = 0;
  private unsubStorage: (() => void) | undefined;
  private readonly inFlight = new Set<Promise<void>>();

  constructor(storage: CheckStorage, options: ChecklistControllerOptions = {}) {
    this.storage = storage;
    this.policy = options.policy ?? DEFAULT_WRITE_POLICY;
    this.onError = options.onError ?? (() => undefined);
    this.canEdit = options.canEdit;
  }

  async load(): Promise<CheckMap> {
    const initial = await this.storage.load();
    this.remote = initial;
    this.recompute();
    if (this.storage.subscribe && !this.unsubStorage) {
      this.unsubStorage = this.storage.subscribe((next) => {
        this.remote = next;
        this.recompute();
        this.notify();
      });
    }
    this.notify();
    return this.state();
  }

  private recompute(): void {
    const merged: Record<string, true> = { ...this.remote };
    for (const batch of this.inFlightBatches) {
      for (const [key, value] of batch.changes) {
        if (value) merged[key] = true;
        else delete merged[key];
      }
    }
    for (const [key, value] of this.pendingEdits) {
      if (value) merged[key] = true;
      else delete merged[key];
    }
    this.checked = merged;
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  state(): CheckMap {
    return this.checked;
  }

  isChecked(partId: string, rowId: string): boolean {
    return this.checked[checkKey(partId, rowId)] === true;
  }

  setChecked(partId: string, rowId: string, value: boolean): void {
    this.setMany([{ partId, rowId, checked: value }]);
  }

  setMany(entries: readonly { readonly partId: string; readonly rowId: string; readonly checked: boolean }[]): boolean {
    if (this.canEdit && !this.canEdit()) {
      throw new Error('閲覧専用のため配線チェックを変更できません。');
    }
    let changed = false;
    for (const entry of entries) {
      const key = checkKey(entry.partId, entry.rowId);
      const current = this.checked[key] === true;
      if (current === entry.checked) continue;
      if (this.pendingEdits.size === 0) this.firstAt = Date.now();
      this.pendingEdits.set(key, entry.checked);
      changed = true;
    }
    if (!changed) return false;
    this.recompute();
    this.notify();
    this.scheduleFlush();
    return true;
  }

  private scheduleFlush(): void {
    if (this.policy.delayMs === 0) {
      void this.flush().catch(() => undefined);
      return;
    }
    clearTimeout(this.timer);
    const untilMax =
      this.policy.maxWaitMs === undefined ? Infinity : this.firstAt + this.policy.maxWaitMs - Date.now();
    this.timer = setTimeout(() => {
      void this.flush().catch(() => undefined);
    }, Math.max(0, Math.min(this.policy.delayMs, untilMax)));
  }

  toggle(partId: string, rowId: string): boolean {
    const next = !this.isChecked(partId, rowId);
    this.setChecked(partId, rowId, next);
    return next;
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pendingEdits.size === 0) return Promise.resolve();
    const batchChanges = new Map(this.pendingEdits);
    this.pendingEdits.clear();
    const batch: InFlightCheckBatch = { changes: batchChanges };
    this.inFlightBatches.push(batch);
    const keys = [...batchChanges.keys()];
    const snapshot: CheckMap = { ...this.checked };

    const removeBatch = () => {
      const idx = this.inFlightBatches.indexOf(batch);
      if (idx >= 0) this.inFlightBatches.splice(idx, 1);
    };

    const p = this.storage.save(snapshot, keys).then(
      () => {
        removeBatch();
        // 送信中に他者から届いた変更を消さないよう、自分が送ったキーだけを確定分へ反映する。
        const nextRemote: Record<string, true> = { ...this.remote };
        for (const [key, value] of batchChanges) {
          if (value) nextRemote[key] = true;
          else delete nextRemote[key];
        }
        this.remote = nextRemote;
        this.recompute();
        this.notify();
      },
      (error) => {
        removeBatch();
        this.recompute();
        this.notify();
        this.onError(error);
        throw error;
      },
    );
    const tracked = p.catch(() => undefined).finally(() => {
      this.inFlight.delete(tracked);
    });
    this.inFlight.add(tracked);
    return p;
  }

  async settle(): Promise<void> {
    await this.flush().catch(() => undefined);
    await Promise.all([...this.inFlight]);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.unsubStorage?.();
    this.unsubStorage = undefined;
    this.listeners.clear();
  }
}
