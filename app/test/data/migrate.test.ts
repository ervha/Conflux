import { describe, expect, it } from 'vitest';
import { LocalPreviewBackend } from '@/backend';
import {
  TRASH_RETENTION_MS,
  checkKey,
  matchesSpaceSnapshot,
  type SpaceSnapshot,
} from '@/data';
import { CubeType, createPart } from '@/domain';
import { makeTestBoard, makeTestPart } from './helpers';

function makeSnapshot(now: number): SpaceSnapshot {
  const board = makeTestBoard(2, 2, '移行テスト', 's1');
  const trashed = makeTestPart(9, { spaceId: 's1', name: 'ごみ箱品' });
  return {
    name: board.name,
    parts: board.parts,
    trash: [{ part: trashed, deletedAt: now - 1000 }],
    memos: board.memos,
    checks: { [checkKey('part-0', 'row-0-0')]: true },
  };
}

describe('matchesSpaceSnapshot', () => {
  it('名前・パーツ・ごみ箱・メモ・チェックがすべて一致すれば true（ごみ箱時刻差やキー順は無視）', () => {
    const now = 1_700_000_000_000;
    const expected = makeSnapshot(now);
    const p0 = expected.parts.get('part-0')!;
    const p1 = expected.parts.get('part-1')!;
    const trashed = expected.trash[0]!.part;
    const expiredTrash = makeTestPart(10, { spaceId: 's1', name: '期限切れ' });

    const actual: SpaceSnapshot = {
      name: expected.name,
      // マップ挿入順とオブジェクトキー順を入れ替える
      parts: new Map([
        ['part-1', { ...p1 }],
        ['part-0', { ...p0, connects: { ...p0.connects }, tags: { ...p0.tags } }],
      ]),
      trash: [
        { part: { ...trashed }, deletedAt: now - 5000 },
        { part: expiredTrash, deletedAt: now - TRASH_RETENTION_MS },
      ],
      memos: { '2': 'メモ2', '1': 'メモ1' },
      checks: { [checkKey('part-0', 'row-0-0')]: true },
    };

    expect(matchesSpaceSnapshot(expected, actual, now)).toBe(true);
  });

  it('いずれか1項目でも異なれば false を返す', () => {
    const now = 1_700_000_000_000;
    const base = makeSnapshot(now);
    const p0 = base.parts.get('part-0')!;
    const trashed = base.trash[0]!.part;

    // スペース名違い
    expect(matchesSpaceSnapshot(base, { ...base, name: '別名' }, now)).toBe(false);

    // パーツ名・中身違い（ID は同一）
    const renamedParts = new Map(base.parts);
    renamedParts.set('part-0', { ...p0, name: '改名パーツ' });
    expect(matchesSpaceSnapshot(base, { ...base, parts: renamedParts }, now)).toBe(false);

    const editedDescParts = new Map(base.parts);
    editedDescParts.set('part-0', { ...p0, description: '説明変更' });
    expect(matchesSpaceSnapshot(base, { ...base, parts: editedDescParts }, now)).toBe(false);

    const editedParamParts = new Map(base.parts);
    editedParamParts.set('part-0', {
      ...createPart({
        id: 'part-0',
        spaceId: 's1',
        cubeType: CubeType.delay,
        order: p0.order,
        name: p0.name,
      }),
      delaySeconds: 10,
    });
    expect(matchesSpaceSnapshot(base, { ...base, parts: editedParamParts }, now)).toBe(false);

    // メモ違い
    expect(matchesSpaceSnapshot(base, { ...base, memos: { ...base.memos, '3': '追加' } }, now)).toBe(false);
    expect(matchesSpaceSnapshot(base, { ...base, memos: { '1': 'メモ1' } }, now)).toBe(false);

    // チェック違い
    expect(
      matchesSpaceSnapshot(
        base,
        { ...base, checks: { ...base.checks, [checkKey('part-1', 'row-1-0')]: true } },
        now,
      ),
    ).toBe(false);
    expect(matchesSpaceSnapshot(base, { ...base, checks: {} }, now)).toBe(false);

    // ごみ箱違い（中身変更・削除・アクティブとの入れ替わり）
    expect(
      matchesSpaceSnapshot(
        base,
        { ...base, trash: [{ part: { ...trashed, name: 'ごみ箱変更' }, deletedAt: now - 1000 }] },
        now,
      ),
    ).toBe(false);
    expect(matchesSpaceSnapshot(base, { ...base, trash: [] }, now)).toBe(false);

    // アクティブ側のパーツがごみ箱へ移った場合
    const withoutP0 = new Map(base.parts);
    withoutP0.delete('part-0');
    expect(
      matchesSpaceSnapshot(
        base,
        {
          ...base,
          parts: withoutP0,
          trash: [...base.trash, { part: p0, deletedAt: now - 500 }],
        },
        now,
      ),
    ).toBe(false);
  });
});

describe('LocalPreviewBackend のログイン移行確認（Issue #71）', () => {
  it('keep_copy 後に端末内で編集してから import を選んでも一致しない間は端末内を削除しない', async () => {
    const now = Date.now();
    const backend = new LocalPreviewBackend({ initialAuth: 'guest', now: () => now });
    const sid = await backend.createSpace('元のスペース名');
    const p1 = createPart({ id: 'p1', spaceId: sid, cubeType: CubeType.buttonOrSwitch, order: 'a', name: '元のパーツ' });
    const p2 = createPart({ id: 'p2', spaceId: sid, cubeType: CubeType.delay, order: 'b', name: 'ごみ箱予定' });

    const guestCtx = await backend.openSpace(sid);
    await guestCtx.handle.ready;
    await guestCtx.handle.apply([
      { t: 'create', part: p1 },
      { t: 'create', part: p2, trashed: true },
      { t: 'memo', ch: '1', text: '初期メモ' },
    ]).done;
    await guestCtx.checkStorage.save({ [checkKey('p1', 'row-1')]: true }, [checkKey('p1', 'row-1')]);
    guestCtx.handle.close();

    // 1回目: keep_copy でクラウドへ取り込む
    await backend.signInWithGoogle('popup');
    const first = await backend.executeLoginMigration('keep_copy');
    expect(first.imported).toEqual([sid]);
    expect(first.keptLocal).toEqual([sid]);

    // 端末側で名前・パーツ・メモ・チェック・ごみ箱を編集
    backend.setPreviewAuthKind('guest');
    const editCtx = await backend.openSpace(sid);
    await editCtx.handle.ready;
    await editCtx.handle.apply([
      { t: 'rename', name: '端末変更後名' },
      { t: 'update', id: 'p1', edits: [{ path: ['name'], value: '端末改名パーツ' }, { path: ['description'], value: '詳細追加' }] },
      { t: 'memo', ch: '2', text: '端末追加メモ' },
      { t: 'purge', id: 'p2' },
    ]).done;
    await editCtx.checkStorage.save(
      { [checkKey('p1', 'row-1')]: true, [checkKey('p1', 'row-2')]: true },
      [checkKey('p1', 'row-2')],
    );
    editCtx.handle.close();

    // 2回目: import を選んでもクラウドと不一致なので端末内を残す
    await backend.signInWithGoogle('popup');
    const second = await backend.executeLoginMigration('import');
    expect(second.alreadyImported).toEqual([sid]);
    expect(second.removedLocal).toEqual([]);
    expect(second.keptLocal).toEqual([sid]);

    // 端末側の編集が残っていること
    backend.setPreviewAuthKind('guest');
    const localAfter = await backend.openSpace(sid);
    await localAfter.handle.ready;
    expect(localAfter.handle.state().name).toBe('端末変更後名');
    expect(localAfter.handle.state().parts.get('p1')?.name).toBe('端末改名パーツ');
    expect(localAfter.handle.state().parts.get('p1')?.description).toBe('詳細追加');
    expect(localAfter.handle.state().memos).toEqual({ '1': '初期メモ', '2': '端末追加メモ' });
    expect(await localAfter.checkStorage.load()).toEqual({
      [checkKey('p1', 'row-1')]: true,
      [checkKey('p1', 'row-2')]: true,
    });
    expect(await localAfter.handle.listTrash()).toEqual([]);
    localAfter.handle.close();

    // クラウド側は上書きされていないこと
    await backend.signInWithGoogle('popup');
    const cloudAfter = await backend.openSpace(sid);
    await cloudAfter.handle.ready;
    expect(cloudAfter.handle.state().name).toBe('元のスペース名');
    expect(cloudAfter.handle.state().parts.get('p1')?.name).toBe('元のパーツ');
    expect(cloudAfter.handle.state().memos).toEqual({ '1': '初期メモ' });
    expect(await cloudAfter.checkStorage.load()).toEqual({ [checkKey('p1', 'row-1')]: true });
    expect((await cloudAfter.handle.listTrash()).map((t) => t.part.id)).toEqual(['p2']);
    cloudAfter.handle.close();

    await backend.dispose();
  });

  it('名前・パーツ中身・メモ・チェック・ごみ箱のいずれか1項目だけが違っても削除しない', async () => {
    const now = Date.now();
    const backend = new LocalPreviewBackend({ initialAuth: 'guest', now: () => now });
    const sid = await backend.createSpace('単独差分確認');
    const p1 = createPart({ id: 'p1', spaceId: sid, cubeType: CubeType.buttonOrSwitch, order: 'a', name: 'P1' });
    const p2 = createPart({ id: 'p2', spaceId: sid, cubeType: CubeType.random, order: 'b', name: 'P2' });

    const ctx = await backend.openSpace(sid);
    await ctx.handle.ready;
    await ctx.handle.apply([
      { t: 'create', part: p1 },
      { t: 'create', part: p2, trashed: true },
      { t: 'memo', ch: '1', text: 'M1' },
    ]).done;
    await ctx.checkStorage.save({ [checkKey('p1', 'row-1')]: true }, [checkKey('p1', 'row-1')]);
    ctx.handle.close();

    await backend.signInWithGoogle('popup');
    await backend.executeLoginMigration('keep_copy');

    const checkStillKept = async () => {
      await backend.signInWithGoogle('popup');
      const res = await backend.executeLoginMigration('import');
      expect(res.alreadyImported).toEqual([sid]);
      expect(res.removedLocal).toEqual([]);
      expect(res.keptLocal).toEqual([sid]);
    };

    const editGuest = async (
      fn: (c: Awaited<ReturnType<typeof backend.openSpace>>) => Promise<void>,
    ) => {
      backend.setPreviewAuthKind('guest');
      const c = await backend.openSpace(sid);
      await c.handle.ready;
      await fn(c);
      c.handle.close();
    };

    // 名前だけ変更 → 戻す
    await editGuest((c) => c.handle.apply([{ t: 'rename', name: '別名' }]).done);
    await checkStillKept();
    await editGuest((c) => c.handle.apply([{ t: 'rename', name: '単独差分確認' }]).done);

    // パーツ中身だけ変更 → 戻す
    await editGuest((c) => c.handle.apply([{ t: 'update', id: 'p1', edits: [{ path: ['description'], value: '追記' }] }]).done);
    await checkStillKept();
    await editGuest((c) => c.handle.apply([{ t: 'update', id: 'p1', edits: [{ path: ['description'], value: '' }] }]).done);

    // メモだけ変更 → 戻す
    await editGuest((c) => c.handle.apply([{ t: 'memo', ch: '1', text: '変更メモ' }]).done);
    await checkStillKept();
    await editGuest((c) => c.handle.apply([{ t: 'memo', ch: '1', text: 'M1' }]).done);

    // チェックだけ変更 → 戻す
    await editGuest((c) => c.checkStorage.save({}, [checkKey('p1', 'row-1')]));
    await checkStillKept();
    await editGuest((c) => c.checkStorage.save({ [checkKey('p1', 'row-1')]: true }, [checkKey('p1', 'row-1')]));

    // ごみ箱だけ変更 → 戻す
    await editGuest((c) => c.handle.apply([{ t: 'purge', id: 'p2' }]).done);
    await checkStillKept();
    await editGuest((c) => c.handle.apply([{ t: 'create', part: p2, trashed: true }]).done);

    // 元に戻した状態では削除される
    await backend.signInWithGoogle('popup');
    const finalRes = await backend.executeLoginMigration('import');
    expect(finalRes.removedLocal).toEqual([sid]);
    await backend.dispose();
  });

  it('keep_copy 後に編集が無ければ再度の import で一致を確認して端末内を削除する', async () => {
    const now = Date.now();
    const backend = new LocalPreviewBackend({ initialAuth: 'guest', now: () => now });
    const sid = await backend.createSpace('そのまま移行');
    const p1 = createPart({ id: 'p1', spaceId: sid, cubeType: CubeType.buttonOrSwitch, order: 'a', name: 'P1' });
    const p2 = createPart({ id: 'p2', spaceId: sid, cubeType: CubeType.random, order: 'b', name: 'P2' });

    const ctx = await backend.openSpace(sid);
    await ctx.handle.ready;
    await ctx.handle.apply([
      { t: 'create', part: p1 },
      { t: 'create', part: p2, trashed: true },
      { t: 'memo', ch: '1', text: 'M1' },
    ]).done;
    await ctx.checkStorage.save({ [checkKey('p1', 'row-1')]: true }, [checkKey('p1', 'row-1')]);
    ctx.handle.close();

    await backend.signInWithGoogle('popup');
    await backend.executeLoginMigration('keep_copy');

    const second = await backend.executeLoginMigration('import');
    expect(second.alreadyImported).toEqual([sid]);
    expect(second.removedLocal).toEqual([sid]);
    expect(second.keptLocal).toEqual([]);

    backend.setPreviewAuthKind('guest');
    expect(await backend.listSpaces()).toEqual([]);

    await backend.dispose();
  });
});
