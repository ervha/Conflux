// 300 パーツのスペースで、操作ごとの書き込み回数、相手が受け取る文書数とバイト数を測る。
import { toChanges, type Command } from '../src/commands.ts';
import { clearEmulatorData, createClient } from '../src/emulator.ts';
import { makeBoard, makePart } from '../src/generate.ts';
import { open, seed, waitFor, type SpaceHandle } from '../src/layouts.ts';
import { canonicalState, orderedConnects, orderedParts } from '../src/model.ts';
import { startProxy } from '../src/netProxy.ts';
import { createInvite, join, randomToken } from '../src/sharing.ts';
import { invert } from '../src/undo.ts';
import { MEASURED } from './layouts.ts';
import { environment, round, save, sleep } from './util.ts';

const N = 300;

await clearEmulatorData();
const writerProxy = await startProxy(0);
const observerProxy = await startProxy(0);
const writer = await createClient('writer', { user: 'owner', firestorePort: writerProxy.port });
const observer = await createClient('observer', { user: 'observer', firestorePort: observerProxy.port });
const env = environment();
const rows: object[] = [];

for (const { id: layout, strategy } of MEASURED) {
  const sid = randomToken();
  await seed(writer, sid, makeBoard(N), strategy);
  await join(observer, await createInvite(writer, sid, 'viewer'));
  const a = open(writer, sid, strategy);
  const b: SpaceHandle = open(observer, sid, strategy);
  await Promise.all([a.ready, b.ready]);
  const ids = () => orderedParts(a.state()).map((p) => p.id);
  const row0 = () => orderedConnects(orderedParts(a.state())[0]!)[0]![0];

  const measure = async (operation: string, run: () => { docWrites: number; commits: number; done: Promise<void> }) => {
    await sleep(300);
    const down = observerProxy.down();
    const up = writerProxy.up();
    const delivered = b.delivered();
    const result = run();
    await result.done;
    await waitFor(b, () => canonicalState(b.state()) === canonicalState(a.state()), 30_000, operation);
    await sleep(300);
    const row = {
      layout, operation, docWrites: result.docWrites, commits: result.commits,
      observerDocs: b.delivered() - delivered,
      observerReceivedKB: round((observerProxy.down() - down) / 1024),
      writerSentKB: round((writerProxy.up() - up) / 1024),
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  };
  const command = (c: Command) => () => {
    const { stats, done } = a.apply(toChanges(a.state(), c));
    return { ...stats, done };
  };

  await measure('名前を1項目変更', command({ type: 'editPart', id: ids()[0]!, edits: [{ path: ['name'], value: '変更後の名前' }] }));
  await measure('コネクト行のチャンネルを1つ変更', command({ type: 'editPart', id: ids()[0]!, edits: [{ path: ['connects', row0(), 'channel'], value: 777 }] }));
  await measure('ドラッグの確定（1パーツの移動）', command({ type: 'movePart', id: ids()[1]!, x: 40, y: 80 }));

  // ドラッグ中の位置も毎フレーム送る場合（60Hz で 1 秒、間引きなし）。
  await measure('ドラッグ中を毎フレーム送る（60回、間引きなし）', () => {
    const target = ids()[2]!;
    const total = { docWrites: 0, commits: 0 };
    const done = (async () => {
      const all: Promise<void>[] = [];
      for (let i = 1; i <= 60; i++) {
        const result = a.apply(toChanges(a.state(), { type: 'movePart', id: target, x: i * 5, y: i * 3 }));
        total.docWrites += result.stats.docWrites;
        total.commits += result.stats.commits;
        all.push(result.done);
        await sleep(1000 / 60);
      }
      await Promise.all(all);
    })();
    return { get docWrites() { return total.docWrites; }, get commits() { return total.commits; }, done };
  });

  await measure('メモを1件保存', command({ type: 'setMemo', ch: 500, text: 'メモを追加' }));
  await measure('パーツを1つ追加', command({ type: 'addPart', part: makePart(1000) }));
  await measure('パーツを1つ複製', command({ type: 'duplicatePart', id: ids()[3]!, newId: 'part_dup' }));
  await measure('パーツを1つ削除', command({ type: 'deletePart', id: 'part_dup' }));
  await measure('一括タグ追加（20件）', command({ type: 'bulkAddTag', ids: ids().slice(0, 20), tag: 'ボス部屋' }));
  const beforeDelete = a.state();
  const deletion = toChanges(beforeDelete, { type: 'bulkDelete', ids: ids().slice(10, 30) });
  await measure('一括削除（20件）', command({ type: 'bulkDelete', ids: ids().slice(10, 30) }));
  await measure('一括削除の Undo（20件）', () => {
    const { changes } = invert({ forward: deletion, before: beforeDelete }, a.state());
    const { stats, done } = a.apply(changes);
    return { ...stats, done };
  });
  await measure('チャンネルの置換（1チャンネル）', command({ type: 'replaceChannel', from: 50, to: 950 }));
  await measure('チャンネルのシフト（CH 1〜100）', command({ type: 'shiftChannels', from: 1, to: 100, delta: 400 }));
  await measure('自動整列（全パーツの座標と順序）', () => {
    const positions = [...ids()].reverse().map((id, i) => ({ id, x: (i % 8) * 430 + 7, y: Math.floor(i / 8) * 260 + 7, order: (i + 1) * 1000 }));
    return command({ type: 'autoLayout', positions })();
  });
  await measure('取り込み（50パーツを追加）', command({ type: 'importParts', parts: Array.from({ length: 50 }, (_, i) => makePart(2000 + i)) }));
  await measure('スペース名の変更', command({ type: 'renameSpace', name: '名前を変更' }));

  a.close();
  b.close();
}

save('writes', { environment: env, parts: N, rows });
await observer.dispose();
await writer.dispose();
await writerProxy.close();
await observerProxy.close();
process.exit(0);
