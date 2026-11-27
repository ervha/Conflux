import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReconnectWatcher, type WatcherState } from '@/data';

describe('reconnectWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(initial: { unsettled?: boolean; online?: boolean; visible?: boolean } = {}) {
    let unsettled = initial.unsettled ?? false;
    let online = initial.online ?? true;
    let visible = initial.visible ?? true;
    let toggles = 0;
    const states: WatcherState[] = [];
    const win = new EventTarget();
    const doc = new EventTarget();

    const watcher = new ReconnectWatcher({
      isUnsettled: () => unsettled,
      isOnline: () => online,
      isVisible: () => visible,
      events: {
        win: win as unknown as Window,
        doc: doc as unknown as Document,
      },
      toggleNetwork: async () => {
        toggles += 1;
      },
      onStateChange: (s) => states.push(s),
    });

    return {
      watcher,
      win,
      doc,
      states,
      getToggles: () => toggles,
      setUnsettled: (next: boolean) => {
        unsettled = next;
        watcher.notify();
      },
      setOnline: (next: boolean) => {
        online = next;
        win.dispatchEvent(new Event(next ? 'online' : 'offline'));
      },
      setVisible: (next: boolean) => {
        visible = next;
        doc.dispatchEvent(new Event('visibilitychange'));
      },
    };
  }

  it('未同期状態が 5 秒続くと切り直しを始め、5/10/12 秒の間隔で繰り返す', async () => {
    const ctx = setup({ unsettled: true });
    ctx.watcher.start();
    expect(ctx.watcher.state).toBe('watching');
    expect(ctx.getToggles()).toBe(0);

    // 5 秒未満では動かない
    await vi.advanceTimersByTimeAsync(4_999);
    expect(ctx.getToggles()).toBe(0);

    // 5 秒で 1 回目
    await vi.advanceTimersByTimeAsync(1);
    expect(ctx.getToggles()).toBe(1);
    expect(ctx.watcher.state).toBe('reconnecting');

    // 次は 10 秒後
    await vi.advanceTimersByTimeAsync(9_999);
    expect(ctx.getToggles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ctx.getToggles()).toBe(2);

    // 上限 12 秒
    await vi.advanceTimersByTimeAsync(11_999);
    expect(ctx.getToggles()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(ctx.getToggles()).toBe(3);

    await vi.advanceTimersByTimeAsync(12_000);
    expect(ctx.getToggles()).toBe(4);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(ctx.getToggles()).toBe(5);

    // 回復すると idle に戻り currentAttempt はリセットされるが、累計の toggleCount は残る
    ctx.setUnsettled(false);
    expect(ctx.watcher.state).toBe('idle');
    expect(ctx.watcher.currentAttempt).toBe(0);
    expect(ctx.watcher.toggleCount).toBe(5);

    // 再度未同期になった場合は初回の 5 秒待ちからやり直す
    ctx.setUnsettled(true);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(ctx.getToggles()).toBe(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(ctx.getToggles()).toBe(6);
    ctx.watcher.stop();
  });

  it('navigator.onLine が false の間は切り直さず、online イベントで即座に切り直す', async () => {
    const ctx = setup({ unsettled: true, online: false });
    ctx.watcher.start();
    expect(ctx.watcher.state).toBe('offline');

    await vi.advanceTimersByTimeAsync(20_000);
    expect(ctx.getToggles()).toBe(0);

    ctx.setOnline(true);
    await Promise.resolve();
    expect(ctx.getToggles()).toBe(1);
    expect(ctx.watcher.state).toBe('reconnecting');
    ctx.watcher.stop();
  });

  it('タブが表示に戻ったとき（visibilitychange）にも未同期なら即座に切り直す', async () => {
    const ctx = setup({ unsettled: true, online: true, visible: false });
    ctx.watcher.start();
    expect(ctx.getToggles()).toBe(0);

    ctx.setVisible(true);
    await Promise.resolve();
    expect(ctx.getToggles()).toBe(1);
    ctx.watcher.stop();
  });

  it('切り直しの実行中に多重でイベントが来ても二重実行しない', async () => {
    let resolveToggle!: () => void;
    let calls = 0;
    const win = new EventTarget();
    const watcher = new ReconnectWatcher({
      isUnsettled: () => true,
      isOnline: () => true,
      events: { win: win as unknown as Window },
      toggleNetwork: () => {
        calls += 1;
        return new Promise<void>((r) => {
          resolveToggle = r;
        });
      },
    });
    watcher.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toBe(1);

    win.dispatchEvent(new Event('online'));
    win.dispatchEvent(new Event('online'));
    expect(calls).toBe(1);

    resolveToggle();
    await Promise.resolve();
    watcher.stop();
  });
});
