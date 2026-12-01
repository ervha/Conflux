// 同期・間引き・Undo・差分履歴・再接続の見張りを1つにまとめた SpaceSession（評価ドキュメント P10・P13・J6・G0 引き継ぎ）。
// 1つのセッションは開いた1つのスペース ID に固定し、切り替え時に他スペースへ書き込まない（#31-3）。
import type { VersionDetails, VersionStorage } from '@/versions/storage';
import type { PartIssue } from '@/domain';
import type { Change } from './changes';
import { isDebouncedCommand, toChanges, type Command } from './commands';
import {
  cloneChanges,
  computeInverseChanges,
  diffSpaceContent,
  isHistoryExpired,
  reconstructContentAt,
  summarizeChanges,
  type DiffEntryOrigin,
  type DiffHistoryEntry,
  type DiffHistoryStorage,
  type RewindTarget,
} from './diffHistory';
import type { SpaceHandle } from './handle';
import {
  canEditWith,
  canonicalContent,
  randomId,
  type Role,
  type SpaceContent,
  type SyncStatus,
  type TrashedPart,
} from './model';
import { ReconnectWatcher, type WatcherEvents, type WatcherState } from './reconnect';
import { DEFAULT_UNDO_LIMIT, UndoStack } from './undo';
import {
  DEFAULT_WRITE_POLICY,
  WriteQueue,
  attachPageLifecycleFlush,
  type LifecycleTargets,
  type QueuePolicy,
  type WriteStats,
} from './writeQueue';

export interface SpaceSessionOptions {
  readonly queuePolicy?: QueuePolicy;
  readonly undoLimit?: number;
  /** true（既定）ならサーバー同期まで待つ。オフライン表示を優先するときは false にできる。 */
  readonly waitForReady?: boolean;
  readonly historyStorage?: DiffHistoryStorage;
  readonly now?: () => number;
  readonly toggleNetwork?: () => Promise<void>;
  readonly backoffMs?: readonly number[];
  readonly isOnline?: () => boolean;
  readonly isVisible?: () => boolean;
  readonly events?: WatcherEvents;
  readonly lifecycleTargets?: LifecycleTargets;
}

export interface DispatchResult {
  readonly stats: WriteStats;
  readonly done: Promise<void>;
}

export interface UndoResult extends DispatchResult {
  readonly skipped: string[];
}

export interface RewindResult extends DispatchResult {
  readonly skipped: string[];
  readonly rewoundCount: number;
}

export class SpaceSession {
  readonly spaceId: string;
  readonly handle: SpaceHandle;

  private readonly queue: WriteQueue;
  private readonly undoStack: UndoStack;
  private readonly historyStorage: DiffHistoryStorage | null;
  private readonly nowFn: () => number;
  private readonly watcher: ReconnectWatcher | null;
  private readonly stopLifecycle: () => void;
  private readonly stopHandleSub: () => void;
  private readonly listeners = new Set<() => void>();
  private historyEntries: DiffHistoryEntry[] = [];
  private nextHistorySeq = 1;
  private historyChain: Promise<void> = Promise.resolve();
  private lastWriteError: unknown | null = null;
  private watcherState: WatcherState = 'idle';
  private closed = false;

  private constructor(handle: SpaceHandle, options: SpaceSessionOptions) {
    this.spaceId = handle.spaceId;
    this.handle = handle;
    this.undoStack = new UndoStack(options.undoLimit ?? DEFAULT_UNDO_LIMIT);
    this.historyStorage = options.historyStorage ?? null;
    this.nowFn = options.now ?? (() => Date.now());

    this.queue = new WriteQueue(handle, options.queuePolicy ?? DEFAULT_WRITE_POLICY, {
      onError: (error) => {
        this.lastWriteError = error;
        this.notify();
      },
      onChange: () => {
        this.watcher?.notify();
        this.notify();
      },
    });

    this.stopLifecycle = attachPageLifecycleFlush(this.queue, options.lifecycleTargets);

    const toggleNetwork = options.toggleNetwork ?? handle.toggleNetwork?.bind(handle);
    if (handle.source === 'cloud' && toggleNetwork) {
      this.watcher = new ReconnectWatcher({
        isUnsettled: () => {
          const meta = this.handle.meta();
          if (meta.fatalError !== null) return false;
          return meta.fromCache || meta.hasPendingWrites || this.queue.hasPending();
        },
        toggleNetwork,
        backoffMs: options.backoffMs,
        isOnline: options.isOnline,
        isVisible: options.isVisible,
        events: options.events,
        onStateChange: (next) => {
          this.watcherState = next;
          this.notify();
        },
        onError: (error) => {
          this.lastWriteError = error;
          this.notify();
        },
      });
    } else {
      this.watcher = null;
    }

    this.stopHandleSub = handle.subscribe(() => {
      if (handle.meta().fatalError !== null) {
        this.watcher?.stop();
      } else {
        this.watcher?.notify();
      }
      this.notify();
    });

    this.watcher?.start();
  }

  static async open(handle: SpaceHandle, options: SpaceSessionOptions = {}): Promise<SpaceSession> {
    const session = new SpaceSession(handle, options);
    try {
      if (options.waitForReady !== false) {
        await handle.ready;
      } else {
        await handle.localReady;
      }
      await session.refreshHistory();
      return session;
    } catch (error) {
      session.close();
      throw error;
    }
  }

  get role(): Role | null {
    return this.handle.role();
  }

  get canEdit(): boolean {
    const r = this.role;
    return r !== null && canEditWith(r);
  }

  get canUndo(): boolean {
    return this.undoStack.canUndo;
  }

  get canRedo(): boolean {
    return this.undoStack.canRedo;
  }

  get lastError(): unknown | null {
    return this.lastWriteError ?? this.handle.meta().fatalError;
  }

  get reconnectAttempts(): number {
    return this.watcher?.toggleCount ?? 0;
  }

  /** 画面に出す内容。サーバー・端末内の内容に未送信の変更を重ねて返す。 */
  view(): SpaceContent {
    return this.queue.view();
  }

  /** 保持期間（30日）内の差分履歴を古い順で返す。 */
  history(now = this.nowFn()): readonly DiffHistoryEntry[] {
    return this.historyEntries.filter((e) => !isHistoryExpired(e.timestamp, now));
  }

  async refreshHistory(now = this.nowFn()): Promise<readonly DiffHistoryEntry[]> {
    if (!this.historyStorage) {
      this.historyEntries = this.historyEntries.filter((e) => !isHistoryExpired(e.timestamp, now));
      return this.historyEntries;
    }
    const storage = this.historyStorage;
    const run = this.historyChain.then(async () => {
      const loaded = await storage.list(this.spaceId, now);
      if (this.closed) return loaded;
      this.historyEntries = loaded;
      const maxSeq = loaded.reduce((max, e) => (e.seq > max ? e.seq : max), 0);
      if (maxSeq >= this.nextHistorySeq) {
        this.nextHistorySeq = maxSeq + 1;
      }
      this.notify();
      return loaded;
    });
    this.historyChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  partIssues(): ReadonlyMap<string, readonly PartIssue[]> {
    return this.handle.partIssues();
  }

  malformedParts(): ReadonlyMap<string, readonly PartIssue[]> {
    return this.handle.malformedParts();
  }

  saveStatus(): SyncStatus {
    if (this.lastError !== null) return 'error';
    if (this.handle.source === 'guest') {
      return this.queue.hasPending() ? 'saving' : 'saved';
    }
    if (this.watcherState === 'offline') return 'offline';
    if (this.watcherState === 'reconnecting') return 'reconnecting';
    const meta = this.handle.meta();
    if (this.queue.hasPending() || meta.hasPendingWrites || meta.fromCache) return 'saving';
    return 'saved';
  }

  clearError(): void {
    this.lastWriteError = null;
    this.notify();
  }

  private recordHistory(
    before: SpaceContent,
    forward: readonly Change[],
    origin: DiffEntryOrigin,
    summary: string,
  ): void {
    const inverse = computeInverseChanges(before, forward);
    if (inverse.length === 0) return;

    const now = this.nowFn();
    const entry: DiffHistoryEntry = {
      id: randomId(),
      spaceId: this.spaceId,
      source: this.handle.source,
      timestamp: now,
      seq: this.nextHistorySeq++,
      origin,
      summary,
      changes: cloneChanges(forward),
      inverse,
    };

    this.historyEntries = [
      ...this.historyEntries.filter((e) => !isHistoryExpired(e.timestamp, now)),
      entry,
    ];

    if (this.historyStorage) {
      const storage = this.historyStorage;
      const run = this.historyChain.then(() => storage.append(entry, now));
      this.historyChain = run.catch((error: unknown) => {
        if (!this.closed) {
          this.lastWriteError = error;
          this.notify();
        }
      });
    }
  }

  dispatch(command: Command): DispatchResult {
    if (this.closed) throw new Error('セッションはすでに閉じています。');
    const role = this.role;
    if (!role || !canEditWith(role)) {
      throw new Error('閲覧専用のため編集できません。');
    }
    if (command.type === 'renameSpace' && role !== 'owner') {
      throw new Error('スペース名の変更はオーナーのみ可能です。');
    }

    const before = this.view();
    const forward = toChanges(before, this.spaceId, command);
    if (forward.length === 0) {
      return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    }

    this.undoStack.push({ forward, before });
    this.recordHistory(before, forward, 'edit', summarizeChanges(before, forward, command));
    const immediate = !isDebouncedCommand(command);
    const result = this.queue.push(forward, { immediate });
    this.notify();
    return result;
  }

  undo(): UndoResult | null {
    return this.revert('undo');
  }

  redo(): UndoResult | null {
    return this.revert('redo');
  }

  private revert(kind: 'undo' | 'redo'): UndoResult | null {
    if (this.closed) throw new Error('セッションはすでに閉じています。');
    const role = this.role;
    if (!role || !canEditWith(role)) {
      throw new Error('閲覧専用のため編集できません。');
    }

    const current = this.view();
    const taken = kind === 'undo' ? this.undoStack.takeUndo(current) : this.undoStack.takeRedo(current);
    if (!taken) return null;

    const skipped = [...taken.skipped];
    const allowedChanges = taken.changes.filter((c) => {
      if (c.t === 'rename' && role !== 'owner') {
        skipped.push('name');
        return false;
      }
      return true;
    });

    if (allowedChanges.length === 0) {
      this.notify();
      return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve(), skipped };
    }

    this.recordHistory(
      current,
      allowedChanges,
      kind,
      kind === 'undo' ? '元に戻す (Undo)' : 'やり直す (Redo)',
    );
    const result = this.queue.push(allowedChanges, { immediate: true });
    this.notify();
    return { ...result, skipped };
  }

  /** 指定された履歴の時点へ現在のスペースを書き換えて巻き戻す（J6）。 */
  async rewindTo(target: RewindTarget): Promise<RewindResult> {
    if (this.closed) throw new Error('セッションはすでに閉じています。');
    const role = this.role;
    if (!role || !canEditWith(role)) {
      throw new Error('閲覧専用のため履歴を巻き戻せません。');
    }

    const now = this.nowFn();
    const validEntries = await this.refreshHistory(now);
    const trashList = await this.handle.listTrash(now);

    if (this.closed) throw new Error('セッションはすでに閉じています。');
    const currentRole = this.role;
    if (!currentRole || !canEditWith(currentRole)) {
      throw new Error('閲覧専用のため履歴を巻き戻せません。');
    }

    const current = this.view();
    const reconstructed = reconstructContentAt(current, validEntries, target);
    const trashedIds = new Set(trashList.map((item) => item.part.id));
    const diffed = diffSpaceContent(current, reconstructed.content, {
      trashedIds,
      canRename: currentRole === 'owner',
    });
    const skipped = [...reconstructed.skipped, ...diffed.skipped];

    if (diffed.changes.length === 0) {
      return {
        stats: { docWrites: 0, commits: 0 },
        done: Promise.resolve(),
        skipped,
        rewoundCount: reconstructed.rewoundCount,
      };
    }

    const targetEntry =
      target.kind === 'after' ? validEntries.find((e) => e.id === target.entryId) : undefined;
    const summary =
      target.kind === 'before-oldest'
        ? '記録開始前の状態へ巻き戻し'
        : `過去の版へ巻き戻し (${targetEntry?.summary ?? target.entryId})`;

    this.undoStack.push({ forward: diffed.changes, before: current });
    this.recordHistory(current, diffed.changes, 'rewind', summary);
    const result = this.queue.push(diffed.changes, { immediate: true });
    this.notify();
    return {
      ...result,
      skipped,
      rewoundCount: reconstructed.rewoundCount,
    };
  }

  async restoreVersion(
    storage: VersionStorage,
    versionId: string,
    backup?: VersionDetails,
  ): Promise<DispatchResult> {
    this.requireVersionRestore(storage);
    await storage.requireWriter();
    const target = await storage.loadPayload(versionId);
    if (!target) throw new Error('版が見つかりません。');

    this.requireVersionRestore(storage);
    await this.queue.settle();
    const trash = new Map((await this.handle.listTrash(this.nowFn())).map(({ part }) => [part.id, part]));
    await storage.requireWriter();
    this.requireVersionRestore(storage);
    const before = this.view();
    const { changes } = diffSpaceContent(before, target, { restoreVersion: true, trash });
    if (changes.length === 0) {
      return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    }

    if (backup) {
      await storage.create(backup, before);
      this.requireVersionRestore(storage);
      if (canonicalContent(this.view()) !== canonicalContent(before)) {
        throw new Error('退避の間にスペースが変更されました。差分を確認してから復元してください。');
      }
    }

    this.undoStack.push({ forward: changes, before });
    this.recordHistory(before, changes, 'edit', '名前つき版を復元');
    const result = this.queue.push(changes, { immediate: true });
    this.notify();
    return result;
  }

  private requireVersionRestore(storage: VersionStorage): void {
    if (this.closed) throw new Error('セッションはすでに閉じています。');
    if (this.handle.source !== 'cloud' || storage.spaceId !== this.spaceId) {
      throw new Error('開いているクラウドスペースの版のみ復元できます。');
    }
    if (this.role !== 'owner' && this.role !== 'editor') {
      throw new Error('版を復元する権限がありません。');
    }
  }

  listTrash(now?: number): Promise<TrashedPart[]> {
    return this.handle.listTrash(now);
  }

  purgeExpiredTrash(now?: number): Promise<string[]> {
    return this.handle.purgeExpiredTrash(now);
  }

  flush(): DispatchResult {
    return this.queue.flush();
  }

  async settle(): Promise<void> {
    await this.queue.settle();
    await this.historyChain;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.queue.flush();
    this.queue.dispose();
    this.watcher?.stop();
    this.stopLifecycle();
    this.stopHandleSub();
    this.handle.close();
    this.listeners.clear();
  }
}
