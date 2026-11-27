// 再接続の見張り（G0 報告 7章の必須要件）。
// 復帰の合図（online イベント等）が出ない回線断（proxy-reset 等）に対応するため、
// 購読がキャッシュのまま・未送信ありの継続時間で見張り、disableNetwork → enableNetwork で切り直す。

export const RECONNECT_BACKOFF_MS: readonly number[] = [5_000, 10_000, 12_000];

export type WatcherState = 'idle' | 'watching' | 'reconnecting' | 'offline';

export interface WatcherEvents {
  readonly win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly doc?: Pick<Document, 'addEventListener' | 'removeEventListener'>;
}

export interface ReconnectWatcherOptions {
  /** 購読のいずれかが fromCache: true、または未送信の書き込みがある状態か。 */
  readonly isUnsettled: () => boolean;
  /** 接続の切り直し（disableNetwork → enableNetwork）。 */
  readonly toggleNetwork: () => Promise<void>;
  /** 繰り返し間隔（既定: 5秒、10秒、上限12秒）。 */
  readonly backoffMs?: readonly number[];
  readonly isOnline?: () => boolean;
  readonly isVisible?: () => boolean;
  readonly events?: WatcherEvents;
  readonly onStateChange?: (state: WatcherState) => void;
  readonly onToggle?: (attempt: number) => void;
  readonly onError?: (error: unknown) => void;
}

export class ReconnectWatcher {
  private readonly isUnsettled: () => boolean;
  private readonly toggleNetwork: () => Promise<void>;
  private readonly backoffMs: readonly number[];
  private readonly isOnline: () => boolean;
  private readonly isVisible: () => boolean;
  private readonly events: WatcherEvents;
  private readonly onStateChange: (state: WatcherState) => void;
  private readonly onToggle: (attempt: number) => void;
  private readonly onError: (error: unknown) => void;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private totalToggles = 0;
  private runningToggle = false;
  private started = false;
  private stopped = false;
  private currentState: WatcherState = 'idle';

  constructor(options: ReconnectWatcherOptions) {
    this.isUnsettled = options.isUnsettled;
    this.toggleNetwork = options.toggleNetwork;
    this.backoffMs = options.backoffMs?.length ? options.backoffMs : RECONNECT_BACKOFF_MS;
    this.isOnline =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine));
    this.isVisible =
      options.isVisible ?? (() => (typeof document === 'undefined' ? true : document.visibilityState === 'visible'));
    this.events = options.events ?? {
      win: typeof window !== 'undefined' ? window : undefined,
      doc: typeof document !== 'undefined' ? document : undefined,
    };
    this.onStateChange = options.onStateChange ?? (() => undefined);
    this.onToggle = options.onToggle ?? (() => undefined);
    this.onError = options.onError ?? (() => undefined);
  }

  get state(): WatcherState {
    return this.currentState;
  }

  get currentAttempt(): number {
    return this.attempt;
  }

  get toggleCount(): number {
    return this.totalToggles;
  }

  private setState(next: WatcherState): void {
    if (this.currentState === next) return;
    this.currentState = next;
    this.onStateChange(next);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private nextDelayMs(): number {
    const index = Math.min(this.attempt, this.backoffMs.length - 1);
    return this.backoffMs[index]!;
  }

  private schedule(): void {
    if (this.stopped || this.timer !== undefined || this.runningToggle) return;
    if (!this.isUnsettled() || !this.isOnline()) return;

    this.setState(this.attempt > 0 ? 'reconnecting' : 'watching');
    const delay = this.nextDelayMs();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.triggerToggle();
    }, delay);
  }

  private async triggerToggle(): Promise<void> {
    if (this.stopped || this.runningToggle) return;
    if (!this.isUnsettled() || !this.isOnline()) {
      this.notify();
      return;
    }

    this.clearTimer();
    this.runningToggle = true;
    this.attempt += 1;
    this.totalToggles += 1;
    this.setState('reconnecting');
    this.onToggle(this.totalToggles);
    try {
      await this.toggleNetwork();
    } catch (error) {
      this.onError(error);
    } finally {
      this.runningToggle = false;
      this.notify();
    }
  }

  private readonly handleOnline = (): void => {
    if (this.stopped) return;
    if (this.isUnsettled() && this.isOnline()) {
      void this.triggerToggle();
    } else {
      this.notify();
    }
  };

  private readonly handleOffline = (): void => {
    if (this.stopped) return;
    this.clearTimer();
    this.setState('offline');
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.stopped) return;
    if (this.isVisible() && this.isUnsettled() && this.isOnline()) {
      void this.triggerToggle();
    }
  };

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    this.events.win?.addEventListener('online', this.handleOnline);
    this.events.win?.addEventListener('offline', this.handleOffline);
    this.events.doc?.addEventListener('visibilitychange', this.handleVisibilityChange);
    // 永続キャッシュに残った前回の未確定分も、起動直後から見張りの対象にする。
    this.notify();
  }

  /** 購読の状態（fromCache / hasPendingWrites）やオンライン状態が変わったときに呼ぶ。 */
  notify(): void {
    if (this.stopped || !this.started) return;
    if (!this.isUnsettled()) {
      this.clearTimer();
      this.attempt = 0;
      if (!this.runningToggle) this.setState('idle');
      return;
    }
    if (!this.isOnline()) {
      this.clearTimer();
      this.setState('offline');
      return;
    }
    if (this.runningToggle) {
      this.setState('reconnecting');
      return;
    }
    this.schedule();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimer();
    this.events.win?.removeEventListener('online', this.handleOnline);
    this.events.win?.removeEventListener('offline', this.handleOffline);
    this.events.doc?.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.attempt = 0;
    this.setState('idle');
  }
}
