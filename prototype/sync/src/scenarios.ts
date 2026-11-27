// 2つのクライアントが、相手の変更を知らないまま編集する場面。
import type { Change } from './changes.ts';
import { toChanges, type Command } from './commands.ts';
import type { Client } from './emulator.ts';
import type { DelayProxy } from './netProxy.ts';
import { makeBoard, makePart } from './generate.ts';
import { open, seed, txHooks, waitFor, type SpaceHandle, type Strategy } from './layouts.ts';
import { canonicalState, orderedConnects, orderedParts, type Part, type SpaceState } from './model.ts';
import { createInvite, join, randomToken } from './sharing.ts';

export const STRATEGIES: { id: string; label: string; strategy: Strategy }[] = [
  { id: 'A0', label: '1文書・配列・全体を後勝ち（現行の再現）', strategy: { layout: 'array', tx: false } },
  { id: 'A1', label: '1文書・配列・トランザクション', strategy: { layout: 'array', tx: true } },
  { id: 'M', label: '1文書・マップ・フィールド更新', strategy: { layout: 'map' } },
  { id: 'P-whole', label: 'パーツ単位・パーツ全項目を後勝ち', strategy: { layout: 'parts', connects: 'map', write: 'whole', version: 'none' } },
  { id: 'P-arr', label: 'パーツ単位・フィールド更新・コネクトは配列', strategy: { layout: 'parts', connects: 'array', write: 'fields', version: 'none' } },
  { id: 'P', label: 'パーツ単位・フィールド更新・コネクトはマップ', strategy: { layout: 'parts', connects: 'map', write: 'fields', version: 'none' } },
  { id: 'P+rev', label: 'P ＋版の確認（拒否するだけ）', strategy: { layout: 'parts', connects: 'map', write: 'fields', version: 'reject' } },
  { id: 'P+rebase', label: 'P ＋版の確認（項目が重ならなければ送り直す）', strategy: { layout: 'parts', connects: 'map', write: 'fields', version: 'rebase' } },
  { id: 'P+tx', label: 'P ＋トランザクション（項目の競合を確認）', strategy: { layout: 'parts', connects: 'map', write: 'fields', version: 'tx' } },
];

const BOARD = () => makeBoard(8, 4);
const ids = orderedParts(BOARD()).map((p) => p.id);
const P0 = ids[0]!;
/** コネクト行が4つあるパーツ。 */
const P3 = ids[3]!;
const [R0, R1] = orderedConnects(BOARD().parts.get(P3)!).map(([id]) => id) as [string, string];

interface Side {
  label: string;
  command: Command;
  /** この編集の意図が、最終状態に残っているか。 */
  kept: (final: SpaceState) => boolean;
}

export interface Scenario {
  id: string;
  title: string;
  a: Side;
  b: Side;
}

const rename = (id: string, name: string): Side => ({
  label: `名前を「${name}」にする`,
  command: { type: 'editPart', id, edits: [{ path: ['name'], value: name }] },
  kept: (s) => s.parts.get(id)?.name === name,
});
const move = (id: string, x: number): Side => ({
  label: '移動する',
  command: { type: 'movePart', id, x, y: 999 },
  kept: (s) => s.parts.get(id)?.x === x,
});
const rowEdit = (id: string, row: string, key: 'channel' | 'label', value: number | string): Side => ({
  label: `コネクト行の ${key} を変える`,
  command: { type: 'editPart', id, edits: [{ path: ['connects', row, key], value }] },
  kept: (s) => s.parts.get(id)?.connects[row]?.[key] === value,
});
const remove = (id: string): Side => ({
  label: 'パーツを削除する',
  command: { type: 'deletePart', id },
  kept: (s) => !s.parts.has(id),
});
const add = (n: number, channel?: number): Side => {
  const part: Part = makePart(n, 1);
  if (channel !== undefined) Object.values(part.connects)[0]!.channel = channel;
  return { label: 'パーツを追加する', command: { type: 'addPart', part }, kept: (s) => s.parts.has(part.id) };
};
const addRow = (id: string, row: string): Side => ({
  label: 'コネクト行を追加する',
  command: { type: 'editPart', id, edits: [{ path: ['connects', row], value: { type: 'receive_basic', label: row, channel: 800, order: 9000 } }] },
  kept: (s) => !!s.parts.get(id)?.connects[row],
});
const tag = (id: string, name: string): Side => ({
  label: `タグ「${name}」を付ける`,
  command: { type: 'bulkAddTag', ids: [id], tag: name },
  kept: (s) => !!s.parts.get(id)?.tags[name],
});
/** CH 1〜10 を +100 する。意図は「1〜10 を使う行が残らない」。 */
const shift: Side = {
  label: 'CH 1〜10 を +100 する（一括）',
  command: { type: 'shiftChannels', from: 1, to: 10, delta: 100 },
  kept: (s) => [...s.parts.values()].every((p) => Object.values(p.connects).every((c) => c.channel > 10)),
};

export const SCENARIOS: Scenario[] = [
  { id: 'S1', title: '別のパーツ', a: rename(P0, 'A'), b: move(P3, 11) },
  { id: 'S2', title: '同じパーツの別の項目（名前と位置）', a: rename(P0, 'A'), b: move(P0, 22) },
  { id: 'S3', title: '同じパーツの別のコネクト行', a: rowEdit(P3, R0, 'channel', 700), b: rowEdit(P3, R1, 'label', 'B') },
  { id: 'S4', title: '同じコネクト行の別の項目', a: rowEdit(P3, R0, 'channel', 700), b: rowEdit(P3, R0, 'label', 'B') },
  { id: 'S5', title: '同じ項目', a: rename(P0, 'A'), b: rename(P0, 'B') },
  { id: 'S6', title: '削除（A）と編集（B）', a: remove(P0), b: rename(P0, 'B') },
  { id: 'S7', title: 'パーツの追加どうし', a: add(100), b: add(101) },
  { id: 'S8', title: '同じパーツへのコネクト行の追加どうし', a: addRow(P0, 'rowA'), b: addRow(P0, 'rowB') },
  { id: 'S9', title: '同じパーツへのタグの追加どうし', a: tag(P0, 'A'), b: tag(P0, 'B') },
  {
    id: 'S10', title: 'メモの削除（A）と追加（B）',
    a: { label: 'CH1 のメモを消す', command: { type: 'setMemo', ch: 1, text: null }, kept: (s) => !('1' in s.memos) },
    b: { label: 'CH7 にメモを足す', command: { type: 'setMemo', ch: 7, text: 'B' }, kept: (s) => s.memos['7'] === 'B' },
  },
  { id: 'S11', title: '一括シフト（A）と、対象パーツの名前変更（B）', a: shift, b: rename(P0, 'B') },
  { id: 'S12', title: '一括シフト（A）と、対象の行のチャンネル変更（B）', a: shift, b: rowEdit(P3, R0, 'channel', 700) },
  { id: 'S13', title: '一括シフト（A）と、対象パーツの削除（B）', a: shift, b: remove(P0) },
  { id: 'S14', title: '一括シフト（A）と、範囲内のパーツの追加（B）', a: shift, b: add(102, 5) },
];

export type Outcome = '反映' | '通知なしで消失' | '拒否（検知できる）';

export interface RunResult {
  strategy: string;
  scenario: string;
  /** 先にサーバーへ届いた側。 */
  first: 'A' | 'B';
  a: Outcome;
  b: Outcome;
  aError?: string;
  bError?: string;
  /** 必須項目が欠けたパーツ。 */
  brokenParts: number;
  /** 両クライアントの表示が、サーバーの最終状態と一致したか。 */
  converged: boolean;
}

const settle = (done: Promise<void>) =>
  done.then(() => undefined, (error: Error) => `${error.name}: ${error.message}`.slice(0, 160));

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}

export interface Actors {
  a: Client;
  b: Client;
  observer: Client;
  /** a と b が経由しているプロキシ。止めることで、両方の書き込みを「送信中」にする。 */
  links: { A: DelayProxy; B: DelayProxy };
}

export async function runScenario(
  { a, b, observer, links }: Actors, strategy: Strategy, strategyId: string,
  scenario: Scenario, first: 'A' | 'B',
): Promise<RunResult> {
  const sid = randomToken();
  await seed(a, sid, BOARD(), strategy);
  await join(b, await createInvite(a, sid, 'editor'));
  await join(observer, await createInvite(a, sid, 'viewer'));
  const handles = { A: open(a, sid, strategy), B: open(b, sid, strategy) };
  await Promise.all([handles.A.ready, handles.B.ready]);

  const sides = { A: scenario.a, B: scenario.b };
  const order = first === 'A' ? (['A', 'B'] as const) : (['B', 'A'] as const);
  const changes: Record<'A' | 'B', Change[]> = {
    A: toChanges(handles.A.state(), sides.A.command),
    B: toChanges(handles.B.state(), sides.B.command),
  };
  const errors: Record<'A' | 'B', string | undefined> = { A: undefined, B: undefined };
  const usesTx = (strategy.layout === 'array' && strategy.tx) || (strategy.layout === 'parts' && strategy.version === 'tx');

  if (usesTx) {
    // トランザクションはオフラインで実行できないので、両方が読み終えてから順に確定させる。
    const gates = { A: gate(), B: gate() };
    const reached = { A: gate(), B: gate() };
    const seen = new Set<string>();
    txHooks.afterRead = async (name) => {
      const key = name === a.name ? 'A' : 'B';
      if (seen.has(key)) return;
      seen.add(key);
      reached[key].release();
      await gates[key].wait;
    };
    const results = {
      A: settle(handles.A.apply(changes.A).done),
      B: settle(handles.B.apply(changes.B).done),
    };
    await Promise.all([reached.A.wait, reached.B.wait]);
    for (const key of order) {
      gates[key].release();
      errors[key] = await results[key];
    }
    txHooks.afterRead = undefined;
  } else {
    links.A.hold();
    links.B.hold();
    const results = {
      A: settle(handles.A.apply(changes.A).done),
      B: settle(handles.B.apply(changes.B).done),
    };
    await new Promise((r) => setTimeout(r, 50));
    for (const key of order) {
      links[key].release();
      errors[key] = await results[key];
    }
  }

  const fresh = open(observer, sid, strategy);
  await fresh.ready;
  const final = fresh.state();
  const expected = canonicalState(final);
  const converged = await Promise.all(
    [handles.A, handles.B].map((h: SpaceHandle) =>
      waitFor(h, () => canonicalState(h.state()) === expected, 5_000).then(() => true, () => false)),
  );
  const outcome = (key: 'A' | 'B'): Outcome =>
    errors[key] ? '拒否（検知できる）' : sides[key].kept(final) ? '反映' : '通知なしで消失';
  const result: RunResult = {
    strategy: strategyId, scenario: scenario.id, first,
    a: outcome('A'), b: outcome('B'), aError: errors.A, bError: errors.B,
    brokenParts: [...final.parts.values()].filter((p) => typeof p.name !== 'string' || !p.connects).length,
    converged: converged.every(Boolean),
  };
  handles.A.close();
  handles.B.close();
  fresh.close();
  return result;
}

