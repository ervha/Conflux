import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChecklistController, checkKey, type CheckMap, type CheckStorage } from '@/data';

describe('ChecklistController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makeStorage(initial: CheckMap = {}) {
    let remote: CheckMap = { ...initial };
    let onUpdate: ((next: CheckMap) => void) | undefined;
    const savedCalls: { readonly next: CheckMap; readonly changedKeys: readonly string[] }[] = [];
    const deferred: { resolve: () => void; reject: (err: unknown) => void }[] = [];
    let holdSaves = false;

    const storage: CheckStorage = {
      load: async () => ({ ...remote }),
      save: (next, changedKeys) => {
        savedCalls.push({ next: { ...next }, changedKeys: [...changedKeys] });
        if (holdSaves) {
          return new Promise<void>((resolve, reject) => {
            deferred.push({ resolve, reject });
          });
        }
        remote = { ...next };
        return Promise.resolve();
      },
      subscribe: (cb) => {
        onUpdate = cb;
        return () => {
          onUpdate = undefined;
        };
      },
    };

    return {
      storage,
      savedCalls,
      deferred,
      setHoldSaves: (hold: boolean) => {
        holdSaves = hold;
      },
      pushRemote: (next: CheckMap) => {
        remote = { ...next };
        onUpdate?.({ ...remote });
      },
    };
  }

  it('300ms・上限 1 秒で間引いて保存し、変更されたキーだけを伝える', async () => {
    const env = makeStorage();
    const ctrl = new ChecklistController(env.storage, { policy: { delayMs: 300, maxWaitMs: 1000 } });
    await ctrl.load();

    for (let i = 0; i < 7; i++) {
      ctrl.setChecked('p0', `r${i}`, true);
      await vi.advanceTimersByTimeAsync(150);
    }
    expect(env.savedCalls).toHaveLength(1);
    expect(env.savedCalls[0]!.changedKeys).toHaveLength(7);

    ctrl.setChecked('p0', 'r0', false);
    expect(ctrl.isChecked('p0', 'r0')).toBe(false);
    await vi.advanceTimersByTimeAsync(299);
    expect(env.savedCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(env.savedCalls).toHaveLength(2);
    expect(env.savedCalls[1]!.changedKeys).toEqual([checkKey('p0', 'r0')]);
    ctrl.close();
  });

  it('送信中に他者から届いた更新を消さずに手元へ保ち、完了後も統合される', async () => {
    const env = makeStorage({ [checkKey('p0', 'existing')]: true });
    env.setHoldSaves(true);
    const ctrl = new ChecklistController(env.storage, { policy: { delayMs: 0 } });
    await ctrl.load();

    ctrl.setChecked('p1', 'mine', true);
    expect(ctrl.isChecked('p1', 'mine')).toBe(true);

    // 自分が送信完了する前に他者のトグルが到着する
    env.pushRemote({
      [checkKey('p0', 'existing')]: true,
      [checkKey('p2', 'theirs')]: true,
    });
    expect(ctrl.isChecked('p1', 'mine')).toBe(true);
    expect(ctrl.isChecked('p2', 'theirs')).toBe(true);

    env.deferred[0]!.resolve();
    await ctrl.settle();
    expect(ctrl.isChecked('p0', 'existing')).toBe(true);
    expect(ctrl.isChecked('p1', 'mine')).toBe(true);
    expect(ctrl.isChecked('p2', 'theirs')).toBe(true);
    ctrl.close();
  });

  it('保存に失敗したときは楽観更新をサーバー状態へ戻し、onError へ通知する', async () => {
    const env = makeStorage({ [checkKey('p0', 'r0')]: true });
    env.setHoldSaves(true);
    const errors: unknown[] = [];
    const ctrl = new ChecklistController(env.storage, {
      policy: { delayMs: 300, maxWaitMs: 1000 },
      onError: (err) => errors.push(err),
    });
    await ctrl.load();

    ctrl.setChecked('p0', 'r0', false);
    ctrl.setChecked('p0', 'r1', true);
    expect(ctrl.isChecked('p0', 'r0')).toBe(false);
    expect(ctrl.isChecked('p0', 'r1')).toBe(true);

    const flushPromise = ctrl.flush();
    env.deferred[0]!.reject(new Error('permission-denied'));

    await expect(flushPromise).rejects.toThrow('permission-denied');
    expect(errors).toHaveLength(1);
    expect(ctrl.isChecked('p0', 'r0')).toBe(true);
    expect(ctrl.isChecked('p0', 'r1')).toBe(false);
    ctrl.close();
  });

  it('canEdit が false のときは変更を拒否して保存を起こさない', async () => {
    const env = makeStorage({ [checkKey('p0', 'r0')]: true });
    const ctrl = new ChecklistController(env.storage, { canEdit: () => false });
    await ctrl.load();

    expect(() => ctrl.toggle('p0', 'r0')).toThrow('閲覧専用');
    expect(ctrl.isChecked('p0', 'r0')).toBe(true);
    expect(env.savedCalls).toHaveLength(0);
    ctrl.close();
  });

  it('setMany は複数行をまとめて更新して 1 回の保存に束ね、閲覧専用では拒否する', async () => {
    const env = makeStorage();
    const ctrl = new ChecklistController(env.storage, {
      policy: { delayMs: 300, maxWaitMs: 1000 },
    });
    await ctrl.load();

    ctrl.setMany([
      { partId: 'p0', rowId: 'r0', checked: true },
      { partId: 'p1', rowId: 'r1', checked: true },
    ]);
    await ctrl.flush();

    expect(env.savedCalls).toHaveLength(1);
    expect(env.savedCalls[0]!.changedKeys).toEqual([checkKey('p0', 'r0'), checkKey('p1', 'r1')]);
    expect(ctrl.isChecked('p0', 'r0')).toBe(true);
    expect(ctrl.isChecked('p1', 'r1')).toBe(true);

    // 同じ値だけを再指定しても余計な保存を発生させない
    ctrl.setMany([{ partId: 'p0', rowId: 'r0', checked: true }]);
    await ctrl.flush();
    expect(env.savedCalls).toHaveLength(1);
    ctrl.close();

    const roCtrl = new ChecklistController(env.storage, { canEdit: () => false });
    await roCtrl.load();
    expect(() => roCtrl.setMany([{ partId: 'p0', rowId: 'r0', checked: false }])).toThrow('閲覧専用');
    expect(env.savedCalls).toHaveLength(1);
    roCtrl.close();
  });
});
