// 同期・間引き・Undo・再接続の見張りを1つにまとめた SpaceSession（評価ドキュメント P10・P13・G0 引き継ぎ）。
// 1つのセッションは開いた1つのスペース ID に固定し、切り替え時に他スペースへ書き込まない（#31-3）。
import type { PartIssue } from '@/domain';
import { isDebouncedCommand, toChanges, type Command } from './commands';
import type { SpaceHandle } from './handle';
import { canEditWith, type Role, type SpaceContent, type SyncStatus, type TrashedPart } from './model';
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

export class SpaceSession {
  readonly spaceId: string;
  readonly handle: SpaceHandle;

  private readonly queue: WriteQueue;
  private readonly undoStack: UndoStack;
  private readonly watcher: ReconnectWatcher | null;
  private readonly stopLifecycle: () => void;
  private readonly stopHandleSub: () => void;
  private readonly listeners = new Set<() => void>();
  private lastWriteError: unknown | null = null;
  private watcherState: WatcherState = 'idle';
  private closed = false;

  private constructor(handle: SpaceHandle, options: SpaceSessionOptions) {
    this.spaceId = handle.spaceId;
    this.handle = handle;
    this.undoStack = new UndoStack(options.undoLimit ?? DEFAULT_UNDO_LIMIT);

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

    const result = this.queue.push(allowedChanges, { immediate: true });
    this.notify();
    return { ...result, skipped };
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

  settle(): Promise<void> {
    return this.queue.settle();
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
