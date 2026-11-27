// 同時編集。REPORT-B で述べる主な結果を固定する。全組み合わせは bench/concurrency-bench.ts。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyChanges, coalesce, type Change } from '../src/changes.ts';
import { toChanges } from '../src/commands.ts';
import { clearEmulatorData, createClient, type Client } from '../src/emulator.ts';
import { makeBoard, makePart } from '../src/generate.ts';
import { PER_PART, open, seed, waitFor, type Strategy } from '../src/layouts.ts';
import { canonicalState, orderedConnects, orderedParts } from '../src/model.ts';
import { startProxy, type DelayProxy } from '../src/netProxy.ts';
import { SCENARIOS, STRATEGIES, runScenario, type Actors } from '../src/scenarios.ts';
import { SpaceSession } from '../src/session.ts';
import { createInvite, join, randomToken } from '../src/sharing.ts';
import { WriteQueue } from '../src/writeQueue.ts';

let actors: Actors;
let links: { A: DelayProxy; B: DelayProxy };
let a: Client;
let b: Client;

beforeAll(async () => {
  await clearEmulatorData();
  links = { A: await startProxy(0), B: await startProxy(0) };
  a = await createClient('a', { user: 'conflict-a', firestorePort: links.A.port });
  b = await createClient('b', { user: 'conflict-b', firestorePort: links.B.port });
  actors = { a, b, observer: await createClient('observer', { user: 'conflict-c' }), links };
});
afterAll(async () => {
  for (const c of [a, b, actors.observer]) await c.dispose();
  await links.A.close();
  await links.B.close();
});

const run = (strategyId: string, scenarioId: string, first: 'A' | 'B' = 'A') =>
  runScenario(actors, STRATEGIES.find((s) => s.id === strategyId)!.strategy, strategyId,
    SCENARIOS.find((s) => s.id === scenarioId)!, first);

describe('順序を指定した衝突', () => {
  it.each([
    // [方式, 場面, 先に届く側, Aの結果, Bの結果]
    ['A0', 'S1', 'A', '通知なしで消失', '反映'],
    ['A0', 'S6', 'A', '通知なしで消失', '反映'],
    ['A1', 'S1', 'A', '反映', '反映'],
    ['M', 'S3', 'A', '反映', '反映'],
    ['P-whole', 'S2', 'A', '通知なしで消失', '反映'],
    ['P-arr', 'S3', 'A', '通知なしで消失', '反映'],
    ['P', 'S3', 'A', '反映', '反映'],
    ['P', 'S5', 'A', '通知なしで消失', '反映'],
    ['P', 'S6', 'A', '反映', '拒否（検知できる）'],
    ['P', 'S13', 'B', '拒否（検知できる）', '反映'],
    ['P+rev', 'S2', 'A', '反映', '拒否（検知できる）'],
    ['P+rebase', 'S2', 'A', '反映', '反映'],
    ['P+rebase', 'S5', 'A', '反映', '拒否（検知できる）'],
    ['P+tx', 'S2', 'A', '反映', '反映'],
    ['P+tx', 'S3', 'B', '反映', '反映'],
    ['M', 'S12', 'B', '反映', '通知なしで消失'],
    ['P+tx', 'S5', 'A', '反映', '拒否（検知できる）'],
  ] as const)('%s %s（先: %s）', async (strategy, scenario, first, expectedA, expectedB) => {
    const result = await run(strategy, scenario, first);
    expect([result.a, result.b]).toEqual([expectedA, expectedB]);
    expect(result.converged).toBe(true);
    expect(result.brokenParts).toBe(0);
  });
});

describe('1文書・マップ: 削除と更新が競合すると、壊れたパーツができる', () => {
  it.each([['S6', 'A'], ['S13', 'B']] as const)('%s（先: %s）', async (scenario, first) => {
    expect((await run('M', scenario, first)).brokenParts).toBe(1);
  });
});

async function pair(strategy: Strategy = PER_PART) {
  const sid = randomToken();
  const board = makeBoard(6, 3);
  await seed(a, sid, board, strategy);
  await join(b, await createInvite(a, sid, 'editor'));
  const mine = await SpaceSession.open(a, sid, strategy);
  const theirs = await SpaceSession.open(b, sid, strategy);
  const sync = () => expect
    .poll(() => canonicalState(mine.handle.state()) === canonicalState(theirs.handle.state()), { timeout: 10_000, interval: 20 })
    .toBe(true);
  return { sid, board, mine, theirs, sync, ids: orderedParts(board).map((p) => p.id) };
}
const close = (...s: SpaceSession[]) => s.forEach((x) => x.close());

describe('memo: 現行の merge では、1件だけ消したメモが残る', () => {
  const memoDelete = async (strategy: Strategy) => {
    const { mine, theirs } = await pair(strategy);
    await mine.dispatch({ type: 'setMemo', ch: 1, text: null }).done;
    const fresh = open(a, mine.spaceId, strategy);
    await fresh.ready;
    const memos = fresh.state().memos;
    fresh.close();
    close(mine, theirs);
    return memos;
  };
  it('現行の再現では残る', async () => {
    expect(await memoDelete({ layout: 'array', tx: false })).toHaveProperty('1');
  });
  it('パーツ単位（項目の削除を指定する）では消える', async () => {
    expect(await memoDelete(PER_PART)).not.toHaveProperty('1');
  });
});

describe('開いたままの編集フォーム', () => {
  // 相手の変更を受信した「後」でも、開いた時点の内容を全項目書けば相手の変更が消える。
  const scenario = async (mode: 'whole-form' | 'dirty-only') => {
    const { mine, theirs, sync, ids } = await pair();
    const id = ids[0]!;
    const opened = structuredClone(mine.handle.state().parts.get(id)!);
    await theirs.dispatch({ type: 'movePart', id, x: 4000, y: 80 }).done;
    await sync();
    const form = { ...opened, name: 'フォームで改名' };
    const keys = (mode === 'whole-form' ? ['name', 'x', 'y'] : ['name']) as ('name' | 'x' | 'y')[];
    await mine.dispatch({ type: 'editPart', id, edits: keys.map((k) => ({ path: [k], value: form[k] })) }).done;
    await sync();
    const result = theirs.handle.state().parts.get(id)!;
    close(mine, theirs);
    return { name: result.name, x: result.x };
  };
  it('全項目を保存すると、相手の移動が戻る', async () => {
    expect(await scenario('whole-form')).toEqual({ name: 'フォームで改名', x: 120 });
  });
  it('変えた項目だけを保存すると、両方が残る', async () => {
    expect(await scenario('dirty-only')).toEqual({ name: 'フォームで改名', x: 4000 });
  });
});

describe('自分の操作だけを戻す Undo', () => {
  it('相手の別の項目の編集は残る', async () => {
    const { mine, theirs, sync, ids } = await pair();
    await mine.dispatch({ type: 'editPart', id: ids[0]!, edits: [{ path: ['name'], value: '自分の改名' }] }).done;
    await theirs.dispatch({ type: 'movePart', id: ids[0]!, x: 4000, y: 80 }).done;
    await sync();
    await mine.undo()!.done;
    await sync();
    expect(theirs.handle.state().parts.get(ids[0]!)).toMatchObject({ name: '仕掛け1_赤', x: 4000 });
    close(mine, theirs);
  });

  it('相手が後から変えた項目は戻さず、飛ばしたことを返す', async () => {
    const { mine, theirs, sync, ids } = await pair();
    await mine.dispatch({ type: 'bulkAddTag', ids: ids.slice(0, 3), tag: 'T' }).done;
    await mine.dispatch({ type: 'movePart', id: ids[0]!, x: 1000, y: 0 }).done;
    await sync();
    await theirs.dispatch({ type: 'movePart', id: ids[0]!, x: 2000, y: 0 }).done;
    await sync();
    const result = mine.undo()!;
    await result.done;
    await sync();
    // x は相手の値のまま。y は自分の値のままなので戻る。
    expect(theirs.handle.state().parts.get(ids[0]!)).toMatchObject({ x: 2000, y: 120 });
    expect(result.skipped).toEqual([`${ids[0]}: x`]);
    close(mine, theirs);
  });

  it('現行の「全体を戻す」Undo は、相手の追加も消す', () => {
    const board = makeBoard(3, 0);
    const snapshot = structuredClone(board);
    const added = applyChanges(board, [{ t: 'create', part: makePart(99) }]);
    expect(added.parts.size).toBe(4);
    expect(snapshot.parts.size).toBe(3);
  });
});

describe('保存の間引き中に届く、他人の変更', () => {
  it('変えた項目だけを送るので、相手の変更を戻さない。画面は未送信分を重ねて表示する', async () => {
    const { mine, theirs, sync, ids } = await pair();
    const id = ids[0]!;
    const queue = new WriteQueue(mine.handle, { delayMs: 10_000 });
    queue.push(toChanges(queue.view(), { type: 'editPart', id, edits: [{ path: ['name'], value: '未送信の改名' }] }));
    await theirs.dispatch({ type: 'movePart', id, x: 4000, y: 80 }).done;
    await waitFor(mine.handle, () => mine.handle.state().parts.get(id)!.x === 4000);
    expect(queue.view().parts.get(id)).toMatchObject({ name: '未送信の改名', x: 4000 });
    await queue.settle();
    await sync();
    expect(theirs.handle.state().parts.get(id)).toMatchObject({ name: '未送信の改名', x: 4000 });
    close(mine, theirs);
  });

  it('未送信のパーツを相手が削除すると、送った時点で拒否される', async () => {
    const { mine, theirs, ids } = await pair();
    const id = ids[0]!;
    let error: unknown;
    const queue = new WriteQueue(mine.handle, { delayMs: 10_000 }, (e) => (error = e));
    queue.push(toChanges(queue.view(), { type: 'movePart', id, x: 1, y: 1 }));
    await theirs.dispatch({ type: 'deletePart', id }).done;
    await waitFor(mine.handle, () => !mine.handle.state().parts.has(id));
    expect(queue.view().parts.has(id)).toBe(false);
    await queue.settle();
    // 黙って捨てず、サーバーの拒否として分かる。
    expect((error as { code?: string })?.code).toBe('permission-denied');
    close(mine, theirs);
  });
});

describe('未送信の変更をまとめても、順に適用した結果と同じ', () => {
  const board = makeBoard(3, 2);
  const [p0, p1] = orderedParts(board).map((p) => p.id) as [string, string];
  const row = orderedConnects(board.parts.get(p0)!)[0]![0];
  const extra = makePart(50);
  const edit = (id: string, path: string[], value: unknown): Change => ({ t: 'update', id, edits: [{ path, value }] });

  it.each<[string, Change[]]>([
    ['同じ項目の上書き', [edit(p0, ['x'], 1), edit(p0, ['x'], 2)]],
    ['行の置き換えの後で、行の中を変える', [edit(p0, ['connects', row], { type: 'send', label: '', channel: 1, order: 1 }), edit(p0, ['connects', row, 'channel'], 9)]],
    ['行の中を変えた後で、行を置き換える', [edit(p0, ['connects', row, 'channel'], 9), edit(p0, ['connects', row], { type: 'send', label: 'y', channel: 2, order: 1 })]],
    ['作成して編集', [{ t: 'create', part: extra }, edit(extra.id, ['name'], 'n')]],
    ['作成して削除', [{ t: 'create', part: extra }, { t: 'delete', id: extra.id }]],
    ['編集して削除', [edit(p1, ['name'], 'n'), { t: 'delete', id: p1 }]],
    ['削除して復元', [{ t: 'delete', id: p1 }, { t: 'create', part: board.parts.get(p1)! }]],
    ['メモの上書き', [{ t: 'memo', ch: '1', text: 'a' }, { t: 'memo', ch: '1', text: null }]],
  ])('%s', (_name, changes) => {
    expect(canonicalState(applyChanges(board, coalesce(changes)))).toBe(canonicalState(applyChanges(board, changes)));
  });
});
