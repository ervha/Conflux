// 保存の間引き（評価ドキュメント 3.3）。
// 最後の入力から delayMs（既定 300ms）、または最初の未送信から maxWaitMs（既定 1000ms）で送る。
import { applyChanges, coalesce, type Change } from './changes';
import type { SpaceContent } from './model';

export interface WriteStats {
  /** 書き込み・削除する文書の数。 */
  readonly docWrites: number;
  /** バッチ commit の回数。 */
  readonly commits: number;
}

export interface WriteTarget {
  state(): SpaceContent;
  apply(changes: readonly Change[]): { stats: WriteStats; done: Promise<void> };
}

export interface QueuePolicy {
  /** 最後の編集から送るまでの時間（ms）。0 は即時。 */
  readonly delayMs: number;
  /** 連続入力が続いても送る上限時間（ms）。省略すると上限なし。 */
  readonly maxWaitMs?: number;
}

export const DEFAULT_WRITE_POLICY: QueuePolicy = { delayMs: 300, maxWaitMs: 1000 };

export interface QueueOptions {
  readonly onError?: (error: unknown) => void;
  readonly onChange?: () => void;
  readonly now?: () => number;
}

interface PendingWaiter {
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

interface InFlightBatch {
  readonly changes: readonly Change[];
}

export class WriteQueue {
  private pendingChanges: Change[] = [];
  private waiters: PendingWaiter[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstAt = 0;
  private readonly inFlight = new Set<Promise<void>>();
  private readonly inFlightBatches: InFlightBatch[] = [];
  private readonly target: WriteTarget;
  private readonly policy: QueuePolicy;
  private readonly onError: (error: unknown) => void;
  private readonly onChange: () => void;
  private readonly now: () => number;
  private disposed = false;

  readonly stats = { docWrites: 0, commits: 0, flushes: 0 };

  constructor(target: WriteTarget, policy: QueuePolicy = DEFAULT_WRITE_POLICY, options: QueueOptions = {}) {
    this.target = target;
    this.policy = policy;
    this.onError = options.onError ?? (() => undefined);
    this.onChange = options.onChange ?? (() => undefined);
    this.now = options.now ?? (() => Date.now());
  }

  push(changes: readonly Change[], options: { immediate?: boolean } = {}): { stats: WriteStats; done: Promise<void> } {
    if (this.disposed) {
      return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    }
    if (changes.length > 0) {
      if (this.pendingChanges.length === 0) this.firstAt = this.now();
      this.pendingChanges = coalesce([...this.pendingChanges, ...changes]);
      this.onChange();
    }

    if (options.immediate || this.policy.delayMs === 0) {
      return this.flush();
    }
    if (this.pendingChanges.length === 0) {
      return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    }

    const done = new Promise<void>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
    done.catch(() => undefined);

    clearTimeout(this.timer);
    const untilMax =
      this.policy.maxWaitMs === undefined ? Infinity : this.firstAt + this.policy.maxWaitMs - this.now();
    const waitMs = Math.max(0, Math.min(this.policy.delayMs, untilMax));
    this.timer = setTimeout(() => {
      this.flush();
    }, waitMs);

    return { stats: { docWrites: 0, commits: 0 }, done };
  }

  /** 画面に出す内容。保存先の最新内容に送信中と未送信の変更を順に重ねて返す。 */
  view(): SpaceContent {
    let current = this.target.state();
    for (const batch of this.inFlightBatches) {
      current = applyChanges(current, batch.changes);
    }
    return applyChanges(current, this.pendingChanges);
  }

  /** 未送信の編集（バッファ中）の件数。 */
  unsentCount(): number {
    return this.pendingChanges.length;
  }

  /** バッファ中または送信中の書き込みがあるか。 */
  hasPending(): boolean {
    return this.pendingChanges.length > 0 || this.inFlight.size > 0;
  }

  /** 未送信の編集をすぐ送る。 */
  flush(): { stats: WriteStats; done: Promise<void> } {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pendingChanges.length === 0) {
      return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    }

    const changes = this.pendingChanges;
    const batchWaiters = this.waiters;
    this.pendingChanges = [];
    this.waiters = [];

    const batchEntry: InFlightBatch = { changes };
    this.inFlightBatches.push(batchEntry);

    const { stats, done } = this.target.apply(changes);
    this.stats.docWrites += stats.docWrites;
    this.stats.commits += stats.commits;
    this.stats.flushes += 1;

    const tracked = done.then(
      () => {
        for (const w of batchWaiters) w.resolve();
      },
      (error: unknown) => {
        this.onError(error);
        for (const w of batchWaiters) w.reject(error);
        throw error;
      },
    );
    tracked.catch(() => undefined);
    const cleanup = tracked.finally(() => {
      const idx = this.inFlightBatches.indexOf(batchEntry);
      if (idx >= 0) this.inFlightBatches.splice(idx, 1);
      this.inFlight.delete(cleanup);
      this.onChange();
    });
    cleanup.catch(() => undefined);
    this.inFlight.add(cleanup);
    this.onChange();

    return { stats, done: tracked };
  }

  async settle(): Promise<void> {
    this.flush();
    await Promise.all([...this.inFlight]);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pendingChanges = [];
    const remaining = this.waiters;
    this.waiters = [];
    for (const w of remaining) w.resolve();
  }
}

export interface LifecycleTargets {
  readonly win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}

/** タブが隠れたとき・閉じる前に未送信分をすぐ送る（評価ドキュメント 3.3）。 */
export function attachPageLifecycleFlush(queue: WriteQueue, targets?: LifecycleTargets): () => void {
  const win = targets?.win ?? (typeof window !== 'undefined' ? window : undefined);
  const doc = targets?.doc ?? (typeof document !== 'undefined' ? document : undefined);

  const onVisibilityChange = () => {
    if (doc?.visibilityState === 'hidden') queue.flush();
  };
  const onPageHide = () => {
    queue.flush();
  };

  doc?.addEventListener('visibilitychange', onVisibilityChange);
  win?.addEventListener('pagehide', onPageHide);

  return () => {
    doc?.removeEventListener('visibilitychange', onVisibilityChange);
    win?.removeEventListener('pagehide', onPageHide);
  };
}
