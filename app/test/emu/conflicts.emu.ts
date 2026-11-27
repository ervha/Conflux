// 同時編集の競合シナリオ（S1〜S14 相当）・間引き中の併用・保存状態遷移。
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { planShift, rowsMissedByPlan } from '@/analysis';
import {
  ReconnectWatcher,
  SpaceSession,
  canonicalContent,
  createInvite,
  createSpace,
  joinWithInvite,
  openFirestoreSpace,
  orderedParts,
  type Command,
} from '@/data';
import { ConnectType, sortConnectRows } from '@/domain';
import { clearEmulatorData, createEmuClient, makeEmuBoard, makeEmuPart, type EmuClient } from './emulator';
import { startHoldProxy, type HoldProxy } from './netProxy';

let links: { readonly a: HoldProxy; readonly b: HoldProxy };
let clientA: EmuClient;
let clientB: EmuClient;
let observer: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  links = { a: await startHoldProxy(), b: await startHoldProxy() };
  clientA = await createEmuClient('conflict-a', { user: 'conflict-a', firestorePort: links.a.port });
  clientB = await createEmuClient('conflict-b', { user: 'conflict-b', firestorePort: links.b.port });
  observer = await createEmuClient('conflict-obs', { user: 'conflict-obs' });
});

afterAll(async () => {
  for (const c of [clientA, clientB, observer]) await c.dispose();
  await links.a.close();
  await links.b.close();
});

async function setupPair(partsCount = 6) {
  const sid = await createSpace(observer.db, observer.authState(), '同時編集テスト', makeEmuBoard(partsCount, 3));
  await joinWithInvite(
    clientA.db,
    clientA.uid,
    sid,
    (await createInvite(observer.db, observer.uid, sid, 'editor')).token,
    'editor',
  );
  await joinWithInvite(
    clientB.db,
    clientB.uid,
    sid,
    (await createInvite(observer.db, observer.uid, sid, 'editor')).token,
    'editor',
  );
  const a = await SpaceSession.open(openFirestoreSpace(clientA.db, clientA.uid, sid), {
    queuePolicy: { delayMs: 0 },
  });
  const b = await SpaceSession.open(openFirestoreSpace(clientB.db, clientB.uid, sid), {
    queuePolicy: { delayMs: 0 },
  });

  const converged = () =>
    expect
      .poll(
        () =>
          !a.handle.meta().hasPendingWrites &&
          !b.handle.meta().hasPendingWrites &&
          canonicalContent(a.view()) === canonicalContent(b.view()),
        { timeout: 10_000, interval: 25 },
      )
      .toBe(true);

  return { sid, a, b, converged };
}

async function runHeld(
  a: SpaceSession,
  b: SpaceSession,
  cmdA: Command,
  cmdB: Command,
  first: 'A' | 'B' = 'A',
): Promise<{ errA: unknown; errB: unknown }> {
  links.a.hold();
  links.b.hold();
  const pA = a.dispatch(cmdA).done.then(
    () => undefined,
    (e: unknown) => e,
  );
  const pB = b.dispatch(cmdB).done.then(
    () => undefined,
    (e: unknown) => e,
  );
  await new Promise((r) => setTimeout(r, 40));
  if (first === 'A') {
    links.a.release();
    const errA = await pA;
    links.b.release();
    const errB = await pB;
    return { errA, errB };
  }
  links.b.release();
  const errB = await pB;
  links.a.release();
  const errA = await pA;
  return { errA, errB };
}

describe('欄単位の後勝ちとソフト削除による同時編集の保持（S1〜S14）', () => {
  it('S1〜S4・S7〜S10: 別のパーツ・別の項目・別の行・別のタグ・メモ追加削除が両方残る', async () => {
    const { a, b, converged } = await setupPair(6);
    const parts = orderedParts(a.view());
    const p0 = parts[0]!;
    const p1 = parts[1]!;
    const rows0 = sortConnectRows(p0.connects);
    const r0 = rows0[0]!.id;
    const r1 = rows0[1]!.id;

    // S2: 同じパーツの別項目（名前と座標）
    let res = await runHeld(
      a,
      b,
      { type: 'editPart', id: p0.id, edits: [{ path: ['name'], value: 'Aの名前' }] },
      { type: 'movePart', id: p0.id, x: 1500, y: 300 },
    );
    expect(res).toEqual({ errA: undefined, errB: undefined });
    await converged();
    expect(b.view().parts.get(p0.id)).toMatchObject({ name: 'Aの名前', x: 1500, y: 300 });

    // S3 & S4: 同じ行の別項目と別の行
    res = await runHeld(
      a,
      b,
      { type: 'editPart', id: p0.id, edits: [{ path: ['connects', r0, 'channel'], value: 700 }] },
      {
        type: 'editPart',
        id: p0.id,
        edits: [
          { path: ['connects', r0, 'label'], value: 'Bのメモ' },
          { path: ['connects', r1, 'channel'], value: 701 },
        ],
      },
    );
    expect(res).toEqual({ errA: undefined, errB: undefined });
    await converged();
    expect(a.view().parts.get(p0.id)!.connects[r0]).toMatchObject({ channel: 700, label: 'Bのメモ' });
    expect(a.view().parts.get(p0.id)!.connects[r1]!.channel).toBe(701);

    // S8 & S9: 同じパーツへの行追加・タグ追加どうし
    res = await runHeld(
      a,
      b,
      {
        type: 'editPart',
        id: p1.id,
        edits: [
          { path: ['connects', 'row-a'], value: { type: ConnectType.receive, channel: 800, label: 'A行', order: 'Z' } },
          { path: ['tags', 'タグA'], value: true },
        ],
      },
      {
        type: 'editPart',
        id: p1.id,
        edits: [
          { path: ['connects', 'row-b'], value: { type: ConnectType.receive, channel: 801, label: 'B行', order: 'a' } },
          { path: ['tags', 'タグB'], value: true },
        ],
      },
    );
    expect(res).toEqual({ errA: undefined, errB: undefined });
    await converged();
    expect(a.view().parts.get(p1.id)!.connects['row-a']).toBeDefined();
    expect(a.view().parts.get(p1.id)!.connects['row-b']).toBeDefined();
    expect(a.view().parts.get(p1.id)!.tags).toEqual({ タグA: true, タグB: true });

    // S10: メモの削除と別チャンネル追加
    res = await runHeld(a, b, { type: 'setMemo', ch: 1, text: null }, { type: 'setMemo', ch: 99, text: 'メモ99' });
    expect(res).toEqual({ errA: undefined, errB: undefined });
    await converged();
    expect('1' in a.view().memos).toBe(false);
    expect(a.view().memos['99']).toBe('メモ99');

    a.close();
    b.close();
  });

  it('S6: ソフト削除が先に入った後の通常更新はルールで拒否され、壊れたパーツを作らない', async () => {
    const { a, b, converged } = await setupPair(3);
    const id = orderedParts(a.view())[0]!.id;

    const res = await runHeld(
      a,
      b,
      { type: 'deletePart', id },
      { type: 'editPart', id, edits: [{ path: ['name'], value: '削除後の更新' }] },
      'A',
    );
    expect(res.errA).toBeUndefined();
    expect((res.errB as { code?: string })?.code).toBe('permission-denied');
    await converged();
    expect(a.view().parts.has(id)).toBe(false);
    expect(b.saveStatus()).toBe('error');

    a.close();
    b.close();
  });

  it('S5 & J3: 同じ項目は後勝ちになり、自分の操作だけを戻す Undo は相手の値を残す', async () => {
    const { a, b, converged } = await setupPair(2);
    const id = orderedParts(a.view())[0]!.id;

    await a.dispatch({
      type: 'editPart',
      id,
      edits: [
        { path: ['name'], value: 'Aの名前' },
        { path: ['x'], value: 600 },
      ],
    }).done;
    await converged();

    await b.dispatch({ type: 'movePart', id, x: 900, y: 120 }).done;
    await converged();

    const undoRes = a.undo()!;
    await undoRes.done;
    await converged();
    expect(undoRes.skipped).toEqual([`${id}: x`]);
    expect(b.view().parts.get(id)).toMatchObject({ name: '仕掛け0', x: 900 });

    a.close();
    b.close();
  });

  it('S13 & S14: 一括シフト中の削除でバッチが拒否され、実行中の追加は rowsMissedByPlan で検出できる', async () => {
    const { a, b, converged } = await setupPair(4);
    const parts = orderedParts(a.view());
    const targetId = parts[0]!.id;

    // S13: 一括シフト中に1件がソフト削除されると permission-denied になる
    const res13 = await runHeld(
      a,
      b,
      { type: 'shiftChannels', from: 1, to: 10, offset: 100 },
      { type: 'deletePart', id: targetId },
      'B',
    );
    expect((res13.errA as { code?: string })?.code).toBe('permission-denied');
    expect(res13.errB).toBeUndefined();
    await converged();

    // S14: 実行中に範囲内へ追加されたパーツを完了後に検出できる
    const plan = planShift(orderedParts(a.view()), new Map(), { from: 1, to: 10, offset: 200 });
    await runHeld(
      a,
      b,
      { type: 'applyChannelPlan', plan },
      { type: 'addPart', part: makeEmuPart(90, { channel: 5, rowCount: 1 }) },
      'A',
    );
    await converged();
    const missed = rowsMissedByPlan(orderedParts(a.view()), plan);
    expect(missed).toHaveLength(1);
    expect(missed[0]!.partId).toBe('part-90');

    a.close();
    b.close();
  });
});

describe('保存の間引きと保存状態の遷移', () => {
  it('オフライン編集は saving になり、再接続後に saved へ戻って相手に届く', async () => {
    const { a, b, converged } = await setupPair(3);
    const id = orderedParts(a.view())[0]!.id;

    await disableNetwork(clientA.db);
    const pending = a.dispatch({
      type: 'editPart',
      id,
      edits: [{ path: ['name'], value: 'オフラインで編集' }],
    });

    await expect.poll(() => a.saveStatus(), { timeout: 5_000 }).toBe('saving');
    expect(a.view().parts.get(id)!.name).toBe('オフラインで編集');

    // ReconnectWatcher 相当の切り直し（disableNetwork -> enableNetwork）で回復
    const watcher = new ReconnectWatcher({
      isUnsettled: () => a.handle.meta().fromCache || a.handle.meta().hasPendingWrites,
      toggleNetwork: async () => {
        await disableNetwork(clientA.db);
        await enableNetwork(clientA.db);
      },
      backoffMs: [50, 100],
    });
    watcher.start();

    await pending.done;
    await converged();
    await expect.poll(() => a.saveStatus(), { timeout: 5_000 }).toBe('saved');
    watcher.stop();
    expect(b.view().parts.get(id)!.name).toBe('オフラインで編集');

    a.close();
    b.close();
  });
});
