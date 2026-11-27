// 保存の間引き。送る前の変更をためてまとめ、静かになるか上限の時間が来たら送る。
import { applyChanges, coalesce, type Change } from './changes.ts';
import type { SpaceHandle, WriteStats } from './layouts.ts';
import type { SpaceState } from './model.ts';

export interface QueuePolicy {
  /** 最後の編集からこの時間が過ぎたら送る。0 は即時。 */
  delayMs: number;
  /** 編集が続いても、最初の未送信の編集からこの時間で送る。省略すると上限なし。 */
  maxWaitMs?: number;
}

export class WriteQueue {
  private pendingChanges: Change[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstAt = 0;
  readonly stats: WriteStats & { flushes: number } = { docWrites: 0, commits: 0, flushes: 0 };
  private readonly inFlight = new Set<Promise<void>>();
  private readonly handle: SpaceHandle;
  private readonly policy: QueuePolicy;
  private readonly onError: (error: unknown) => void;

  constructor(handle: SpaceHandle, policy: QueuePolicy, onError: (error: unknown) => void = () => undefined) {
    this.handle = handle;
    this.policy = policy;
    this.onError = onError;
  }

  push(changes: Change[]): void {
    if (changes.length === 0) return;
    if (this.pendingChanges.length === 0) this.firstAt = performance.now();
    this.pendingChanges = coalesce([...this.pendingChanges, ...changes]);
    if (this.policy.delayMs === 0) return this.flush();
    clearTimeout(this.timer);
    const untilMax = this.policy.maxWaitMs === undefined
      ? Infinity
      : this.firstAt + this.policy.maxWaitMs - performance.now();
    this.timer = setTimeout(() => this.flush(), Math.max(0, Math.min(this.policy.delayMs, untilMax)));
  }

  /** 画面に出す内容。サーバー側の内容に、未送信の変更を重ねる。 */
  view(): SpaceState {
    return applyChanges(this.handle.state(), this.pendingChanges);
  }

  unsent(): number {
    return this.pendingChanges.length;
  }

  /** ドラッグの確定、画面を閉じる直前（pagehide）などで呼ぶ。 */
  flush(): void {
    clearTimeout(this.timer);
    if (this.pendingChanges.length === 0) return;
    const changes = this.pendingChanges;
    this.pendingChanges = [];
    const { stats, done } = this.handle.apply(changes);
    this.stats.docWrites += stats.docWrites;
    this.stats.commits += stats.commits;
    this.stats.flushes += 1;
    const tracked: Promise<void> = done.catch(this.onError).finally(() => this.inFlight.delete(tracked));
    this.inFlight.add(tracked);
  }

  async settle(): Promise<void> {
    this.flush();
    await Promise.all(this.inFlight);
  }
}
