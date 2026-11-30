import { describe, expect, it } from 'vitest';
import { planDragConnection } from '@/analysis/dragConnection';
import { applyChanges, GuestStore, MemoryStore, openGuestSpace, SpaceSession, toChanges, type Command } from '@/data';
import { ConnectType, CubeType } from '@/domain';
import { makeTestPart } from './helpers';

const source = makeTestPart(0, { channel: 4 });
const target = makeTestPart(1, { cubeType: CubeType.commonOther, channel: 9 });
const parts = new Map([[source.id, source], [target.id, target]]);
const request = { sourcePartId: source.id, sourceRowId: 'row-0-0', targetPartId: target.id, targetRowId: 'row-1-0' };
const ports = { ...request, sourceRowId: null, targetRowId: null };

describe('planDragConnection', () => {
  it('元のチャンネルを再利用し、ドロップ先の使用済み受信種別を候補から外す', () => {
    const result = planDragConnection(parts, request);
    expect(result).toMatchObject({
      kind: 'ready', channel: 4, source: { kind: 'existing', type: ConnectType.sendOn },
    });
    if (result.kind !== 'ready') throw new Error(result.kind);
    expect(result.targetTypes).toContain(ConnectType.enable);
    expect(result.targetTypes).not.toContain(ConnectType.show);
  });

  it('受信行から受信行へのドロップでも、相手パーツに追加できる送信種別を返す', () => {
    const receiver = makeTestPart(2, { cubeType: CubeType.commonOther, channel: 7 });
    const other = makeTestPart(0, { rowCount: 2 });
    const board = new Map([[other.id, other], [receiver.id, receiver]]);
    expect(planDragConnection(board, {
      sourcePartId: receiver.id, sourceRowId: 'row-2-0', targetPartId: other.id, targetRowId: 'row-0-1',
    })).toMatchObject({
      kind: 'ready', channel: 7, source: { kind: 'existing', type: ConnectType.show },
      targetTypes: [ConnectType.sendOff],
    });
  });

  it('送信行から送信行へのドロップでも、相手パーツに受信行を追加できる', () => {
    const other = makeTestPart(2);
    const board = new Map([...parts, [other.id, other]]);
    expect(planDragConnection(board, {
      ...request, targetPartId: other.id, targetRowId: 'row-2-0',
    })).toMatchObject({
      kind: 'ready', channel: 4, targetTypes: expect.arrayContaining([ConnectType.turnOn]),
    });
  });

  it('送信数の上限に達したパーツから新規送信行を追加できない', () => {
    const random = makeTestPart(2, { cubeType: CubeType.random, rowCount: 5 });
    const fullSender = {
      ...random,
      connects: Object.fromEntries(Object.entries(random.connects).map(([id, row]) => [
        id, { ...row, type: ConnectType.sendRandom },
      ])),
    };
    const board = new Map([...parts, [fullSender.id, fullSender]]);
    expect(planDragConnection(board, { ...ports, sourcePartId: fullSender.id }))
      .toEqual({ kind: 'no-send-types' });
  });

  it('新規ポートから行にドロップするときも最小の空きチャンネルを割り当てる', () => {
    expect(planDragConnection(parts, { ...request, sourceRowId: null })).toMatchObject({
      kind: 'ready', channel: 1, source: { kind: 'new', types: [ConnectType.sendOff] },
    });
  });

  it('自己接続、消えた元の行、相補的な種別を追加できない接続を拒む', () => {
    expect(planDragConnection(parts, { ...request, targetPartId: source.id })).toEqual({ kind: 'self-connection' });
    expect(planDragConnection(parts, { ...request, sourceRowId: 'removed' })).toEqual({ kind: 'missing-endpoint' });
    expect(planDragConnection(parts, {
      sourcePartId: target.id, sourceRowId: null, targetPartId: source.id,
    })).toEqual({ kind: 'no-send-types' });
  });

  it('空き不足を返し、既存行からはチャンネルを再利用できる', () => {
    const occupied = makeTestPart(2, { rowCount: 999, channel: 1 });
    const board = new Map([...parts, [occupied.id, occupied]]);
    expect(planDragConnection(board, ports)).toEqual({ kind: 'insufficient-free-channels' });
    expect(planDragConnection(board, request)).toMatchObject({ kind: 'ready', channel: 4 });
  });
});

describe('connectParts', () => {
  const content = { name: '接続テスト', parts, memos: {} };
  const newConnection: Command = {
    type: 'connectParts', request: ports, channel: 1,
    sourceType: ConnectType.sendOff, targetType: ConnectType.enable, label: '開始',
  };

  it('既存行を再利用するときは相手側にだけ追加し、既存行を保つ', () => {
    const changes = toChanges(content, source.spaceId, {
      type: 'connectParts', request, channel: 4,
      sourceType: ConnectType.sendOn, targetType: ConnectType.enable, label: '共有',
    });
    expect(changes).toHaveLength(1);
    const after = applyChanges(content, changes);
    expect(after.parts.get(source.id)).toEqual(source);
    expect(after.parts.get(target.id)!.connects['row-1-0']).toEqual(target.connects['row-1-0']);
    expect(Object.values(after.parts.get(target.id)!.connects)).toContainEqual(expect.objectContaining({
      type: ConnectType.enable, channel: 4, label: '共有',
    }));
  });

  it('確認後に使用済みとなったチャンネルや受信種別ではどちらの行も書かない', () => {
    const occupied = makeTestPart(2, { channel: 1 });
    const updatedTarget = {
      ...target,
      connects: { ...target.connects, added: { type: ConnectType.enable, channel: 8, label: '', order: 'z' } },
    };
    const updated = [
      new Map([...parts, [occupied.id, occupied]]),
      new Map([...parts, [target.id, updatedTarget]]),
    ];
    for (const currentParts of updated) {
      expect(toChanges({ ...content, parts: currentParts }, source.spaceId, newConnection)).toEqual([]);
    }
  });

  it('新規の2行を1バッチで保存し、差分履歴と1回のUndo・Redoにまとめる', async () => {
    const store = new GuestStore(new MemoryStore());
    await store.load();
    await store.saveAll({ id: source.spaceId, ...content, trash: [], checks: {} });
    const session = await SpaceSession.open(openGuestSpace(store, source.spaceId));
    try {
      const result = session.dispatch(newConnection);
      expect(result.stats).toEqual({ docWrites: 2, commits: 1 });
      await result.done;
      const added = session.view().parts;
      expect(Object.values(added.get(source.id)!.connects)).toContainEqual(expect.objectContaining({
        type: ConnectType.sendOff, channel: 1, label: '開始',
      }));
      expect(Object.values(added.get(target.id)!.connects)).toContainEqual(expect.objectContaining({
        type: ConnectType.enable, channel: 1, label: '開始',
      }));
      expect(session.history()).toEqual([expect.objectContaining({
        origin: 'edit', summary: 'パーツを接続', changes: [
          expect.objectContaining({ t: 'update', id: source.id, edits: [{ path: ['connects', expect.any(String)], value: expect.any(Object) }] }),
          expect.objectContaining({ t: 'update', id: target.id, edits: [{ path: ['connects', expect.any(String)], value: expect.any(Object) }] }),
        ],
      })]);
      await session.undo()!.done;
      expect(session.view().parts).toEqual(parts);
      expect(session.undo()).toBeNull();
      await session.redo()!.done;
      expect(session.view().parts).toEqual(added);
    } finally {
      session.close();
    }
  });
});
