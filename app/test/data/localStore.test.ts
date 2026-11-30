import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPACE_NAME,
  GuestStore,
  MemoryStore,
  SCHEMA_VERSION,
  TRASH_RETENTION_MS,
  checkKey,
  isPristine,
  openGuestSpace,
  partKey,
  quarantineKey,
  spaceKey,
  type GuestSpace,
} from '@/data';
import { CubeType } from '@/domain';
import { makeTestBoard, makeTestPart } from './helpers';

describe('localStore', () => {
  it('スペース・パーツ・ごみ箱・配線チェックを保存して読み込める', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();

    const board = makeTestBoard(2, 1, 'ローカル');
    const trashed = makeTestPart(9, { spaceId: 's1' });
    const now = Date.now();
    const guest: GuestSpace = {
      id: 's1',
      ...board,
      trash: [{ part: trashed, deletedAt: now - 1000 }],
      checks: { [checkKey('part-0', 'row-0-0')]: true },
    };
    await store.saveAll(guest);

    const reloaded = await new GuestStore(kv).load(now);
    expect(reloaded.problems).toEqual([]);
    expect(reloaded.spaces).toHaveLength(1);
    expect(reloaded.spaces[0]!.parts.size).toBe(2);
    expect(reloaded.spaces[0]!.trash).toHaveLength(1);
    expect(reloaded.spaces[0]!.checks).toEqual(guest.checks);
  });

  it('旧タイマーの秒数を読み込み、種別ごとの秒数と増減の設定に変換する', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();
    await store.saveAll({ id: 's1', name: 'テスト', parts: new Map(), memos: {}, trash: [], checks: {} });

    const timerA = { ...makeTestPart(0, { spaceId: 's1' }), cubeType: CubeType.timerA, timerSeconds: 18, timerSendSeconds: 3 };
    const timerB = { ...makeTestPart(1, { spaceId: 's1' }), cubeType: CubeType.timerB, timerSeconds: 24, timerSendSeconds: 9 };
    for (const part of [timerA, timerB]) {
      await kv.set(partKey('s1', part.id), JSON.stringify({ schema: SCHEMA_VERSION, value: { part } }));
    }

    const reloaded = await new GuestStore(kv).load();
    expect(reloaded.problems).toEqual([]);
    const parts = reloaded.spaces[0]!.parts;
    expect(parts.get(timerA.id)).toMatchObject({ timerSendSeconds: 18, timerAddSeconds: 5, timerSubSeconds: 5 });
    expect(parts.get(timerA.id)).not.toHaveProperty('timerSeconds');
    expect(parts.get(timerB.id)).toMatchObject({ timerInitialSeconds: 24, timerAddSeconds: 5, timerSubSeconds: 5 });
    expect(parts.get(timerB.id)).not.toHaveProperty('timerSendSeconds');
  });

  it('30日を過ぎたごみ箱パーツは読み込み時と一覧取得時に自動削除される（J2）', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();

    const now = 1_700_000_000_000;
    const freshPart = makeTestPart(0, { spaceId: 's1' });
    const expiredPart = makeTestPart(1, { spaceId: 's1' });
    await store.saveAll({
      id: 's1',
      name: 'テスト',
      parts: new Map(),
      memos: {},
      trash: [
        { part: freshPart, deletedAt: now - (TRASH_RETENTION_MS - 60_000) },
        { part: expiredPart, deletedAt: now - TRASH_RETENTION_MS },
      ],
      checks: {},
    });

    const loaded = await new GuestStore(kv).load(now);
    expect(loaded.spaces[0]!.trash.map((t) => t.part.id)).toEqual([freshPart.id]);
    expect(await kv.get(partKey('s1', expiredPart.id))).toBeUndefined();

    // openGuestSpace 経由の listTrash でも期限切れを自動で消す
    const handle = openGuestSpace(new GuestStore(kv), 's1');
    await handle.ready;
    const after30Days = await handle.listTrash(now + TRASH_RETENTION_MS);
    expect(after30Days).toEqual([]);
    expect(await kv.get(partKey('s1', freshPart.id))).toBeUndefined();
    handle.close();
  });

  it('1件の破損は退避して上書きや削除を防ぎ、他の正常なパーツは読み込む（#31-7）', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();
    const board = makeTestBoard(3, 1, '破損あり', 's1');
    await store.saveAll({ id: 's1', ...board, trash: [], checks: {} });

    const brokenKey = partKey('s1', 'part-1');
    await kv.set(brokenKey, '{"schema":1,"value":{"part":');

    const reader = new GuestStore(kv);
    const loaded = await reader.load();
    expect(loaded.spaces[0]!.parts.size).toBe(2);
    expect(loaded.problems.map((p) => p.key)).toEqual([brokenKey]);
    expect(await kv.get(quarantineKey(brokenKey))).toBe('{"schema":1,"value":{"part":');
    await expect(reader.savePart('s1', board.parts.get('part-1')!)).rejects.toThrow('破損したキー');
    expect(await reader.removeSpace('s1')).toBe(false);
    expect(await kv.get(brokenKey)).toBe('{"schema":1,"value":{"part":');
  });

  it('知らないスキーマ版と保存先の読み込み失敗では上書きを拒否する（#31-7）', async () => {
    const kv = new MemoryStore();
    await kv.set(spaceKey('s1'), JSON.stringify({ schema: SCHEMA_VERSION + 99, value: { name: 'x', memos: {} } }));
    const store = new GuestStore(kv);
    const res = await store.load();
    expect(res.problems).toHaveLength(1);
    await expect(store.saveSpaceMeta('s1', '上書き', {})).rejects.toThrow('破損したキー');

    const brokenKv = new MemoryStore();
    brokenKv.keys = async () => {
      throw new Error('storage down');
    };
    const unloaded = new GuestStore(brokenKv);
    await expect(unloaded.load()).rejects.toThrow('storage down');
    await expect(unloaded.saveSpaceMeta('s1', 'x', {})).rejects.toThrow('読み込まれていない');
  });

  it('isPristine は中身のない初期スペースだけを true と判定する', () => {
    const empty: GuestSpace = {
      id: 's0',
      name: DEFAULT_SPACE_NAME,
      parts: new Map(),
      memos: {},
      trash: [],
      checks: {},
    };
    expect(isPristine(empty)).toBe(true);
    expect(isPristine({ ...empty, name: '名前を変えた' })).toBe(false);
    expect(isPristine({ ...empty, memos: { '1': 'メモ' } })).toBe(false);
    expect(isPristine({ ...empty, checks: { 'p:r': true } })).toBe(false);
    expect(isPristine({ ...empty, trash: [{ part: makeTestPart(0), deletedAt: 1 }] })).toBe(false);
  });
});
