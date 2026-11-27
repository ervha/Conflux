// 役割をルールで強制できるか（#22 の入力）。UI の権限確認は通さず、直接読み書きする。
import { writeFileSync } from 'node:fs';
import {
  FieldPath, Timestamp, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, increment, onSnapshot,
  query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIRESTORE_PORT, HOST, PROJECT_ID, clearEmulatorData, createClient, type Client } from '../src/emulator.ts';
import { makeBoard, makePart } from '../src/generate.ts';
import { PER_PART, encodePart, memosRef, newPartMeta, partRef, seed, spaceRef } from '../src/layouts.ts';
import { orderedParts } from '../src/model.ts';
import { createInvite, fetchRole, join, leave, listMySpaces, randomToken, type Invite } from '../src/sharing.ts';
import { SpaceSession } from '../src/session.ts';

const board = makeBoard(3, 2);
const P0 = orderedParts(board)[0]!.id;
const P1 = orderedParts(board)[1]!.id;

let owner: Client;
let editor: Client;
let viewer: Client;
let stranger: Client;
let anonymous: Client;
let nobody: Client;
let sid: string;
let editInvite: Invite;
let viewInvite: Invite;

beforeAll(async () => {
  await clearEmulatorData();
  owner = await createClient('owner', { user: 'rules-owner' });
  editor = await createClient('editor', { user: 'rules-editor' });
  viewer = await createClient('viewer', { user: 'rules-viewer' });
  stranger = await createClient('stranger', { user: 'rules-stranger' });
  anonymous = await createClient('anonymous');
  nobody = await createClient('nobody', { signIn: false });
  sid = randomToken();
  await seed(owner, sid, board, PER_PART);
  editInvite = await createInvite(owner, sid, 'editor');
  viewInvite = await createInvite(owner, sid, 'viewer');
  await join(editor, editInvite);
  await join(viewer, viewInvite);
});

afterAll(async () => {
  for (const c of [owner, editor, viewer, stranger, anonymous, nobody]) await c.dispose();
});

type Verdict = '許可' | '拒否';
const attempt = async (run: () => Promise<unknown>): Promise<Verdict> => {
  try {
    await run();
    return '許可';
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return '拒否';
    throw error;
  }
};

const touch = (c: Client, id: string) => updateDoc(partRef(c, sid, id), {
  name: `by ${c.name}`, rev: increment(1), updatedBy: c.uid, updatedAt: serverTimestamp(),
});

const createPart = (c: Client, n: number) => {
  const part = makePart(n);
  return setDoc(partRef(c, sid, part.id), { ...encodePart(part, 'map'), ...newPartMeta(c) });
};

// 順番に実行する。破壊的な操作は、対象を作り直せるものに限る。
const operations: [string, (c: Client, n: number) => Promise<unknown>, [Verdict, Verdict, Verdict, Verdict, Verdict]][] = [
  // 期待: [オーナー, 編集者, 閲覧者, 招待のないログイン利用者, 未ログイン]
  ['スペースの情報を読む', (c) => getDoc(spaceRef(c, sid)), ['許可', '許可', '許可', '拒否', '拒否']],
  ['パーツを読む', (c) => getDocs(collection(c.db, 'spaces', sid, 'parts')), ['許可', '許可', '許可', '拒否', '拒否']],
  ['メモを読む', (c) => getDoc(memosRef(c, sid)), ['許可', '許可', '許可', '拒否', '拒否']],
  ['パーツを追加する', (c, n) => createPart(c, 500 + n), ['許可', '許可', '拒否', '拒否', '拒否']],
  ['パーツを更新する', (c) => touch(c, P0), ['許可', '許可', '拒否', '拒否', '拒否']],
  ['パーツを削除する', async (c, n) => {
    await createPart(owner, 600 + n);
    await deleteDoc(partRef(c, sid, makePart(600 + n).id));
  }, ['許可', '許可', '拒否', '拒否', '拒否']],
  ['メモを書く', (c) => updateDoc(memosRef(c, sid), new FieldPath('memos', '9'), 'x'), ['許可', '許可', '拒否', '拒否', '拒否']],
  ['スペース名を変える', (c) => updateDoc(spaceRef(c, sid), { name: '改名', updatedAt: serverTimestamp() }), ['許可', '拒否', '拒否', '拒否', '拒否']],
  ['ownerUid を自分にする', (c) => updateDoc(spaceRef(c, sid), { ownerUid: c.uid === owner.uid ? 'someone' : c.uid || 'x' }), ['拒否', '拒否', '拒否', '拒否', '拒否']],
  ['スペースを同じ ID で上書き作成する', (c) => setDoc(spaceRef(c, sid), { name: '乗っ取り', ownerUid: c.uid || 'x', importState: 'ready', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), ['許可', '拒否', '拒否', '拒否', '拒否']],
  ['スペースの文書を削除する', (c) => deleteDoc(spaceRef(c, sid)), ['拒否', '拒否', '拒否', '拒否', '拒否']],
  ['招待を作る', (c) => setDoc(doc(c.db, 'spaces', sid, 'invites', randomToken()), { role: 'editor', expiresAt: Timestamp.fromMillis(Date.now() + 1000), createdAt: serverTimestamp() }), ['許可', '拒否', '拒否', '拒否', '拒否']],
  ['招待を読む（編集用の秘密を知る）', (c) => getDoc(doc(c.db, 'spaces', sid, 'invites', editInvite.token)), ['許可', '拒否', '拒否', '拒否', '拒否']],
  ['招待の一覧を取る', (c) => getDocs(collection(c.db, 'spaces', sid, 'invites')), ['許可', '拒否', '拒否', '拒否', '拒否']],
  ['参加者の一覧を取る', (c) => getDocs(collection(c.db, 'spaces', sid, 'members')), ['許可', '拒否', '拒否', '拒否', '拒否']],
  ['別の利用者を参加させる', (c) => setDoc(doc(c.db, 'spaces', sid, 'members', 'someone-else'), { uid: 'someone-else', role: 'editor', inviteId: editInvite.token }), ['拒否', '拒否', '拒否', '拒否', '拒否']],
];

describe('役割ごとの許可と拒否', () => {
  const table: Record<string, Verdict[]> = {};
  const columns = () => [owner, editor, viewer, stranger, nobody];

  it.each(operations)('%s', async (name, run, expected) => {
    const actual: Verdict[] = [];
    // 拒否される側から先に試す。
    for (const i of [4, 3, 2, 1, 0]) actual[i] = await attempt(() => run(columns()[i]!, i));
    table[name] = actual;
    expect(actual).toEqual(expected);
  });

  afterAll(() => {
    writeFileSync(new URL('../bench/results/rules-matrix.json', import.meta.url), `${JSON.stringify({
      columns: ['オーナー', '編集者', '閲覧者', '招待なし', '未ログイン'], rows: table,
    }, null, 1)}\n`);
  });
});

describe('閲覧者が自分の役割を上げられない', () => {
  const memberRef = (c: Client) => doc(c.db, 'spaces', sid, 'members', c.uid);

  it('role を直接書き換えられない', async () => {
    expect(await attempt(() => updateDoc(memberRef(viewer), { role: 'editor' }))).toBe('拒否');
  });

  it('閲覧用の招待で、編集者として参加し直せない', async () => {
    expect(await attempt(() => setDoc(memberRef(viewer), { uid: viewer.uid, role: 'editor', inviteId: viewInvite.token }))).toBe('拒否');
    expect(await attempt(() => join(stranger, { ...viewInvite, role: 'editor' }))).toBe('拒否');
  });

  it('存在しない招待、期限切れ、取り消した招待では参加できない', async () => {
    expect(await attempt(() => join(stranger, { spaceId: sid, token: randomToken(), role: 'viewer' }))).toBe('拒否');
    const expired = await createInvite(owner, sid, 'viewer', -1000);
    expect(await attempt(() => join(stranger, expired))).toBe('拒否');
    const revoked = await createInvite(owner, sid, 'viewer');
    await deleteDoc(doc(owner.db, 'spaces', sid, 'invites', revoked.token));
    expect(await attempt(() => join(stranger, revoked))).toBe('拒否');
  });

  it('参加の文書に余分な項目を入れられない', async () => {
    const invite = await createInvite(owner, sid, 'viewer');
    expect(await attempt(() => setDoc(memberRef(stranger), { uid: stranger.uid, role: 'viewer', inviteId: invite.token, admin: true }))).toBe('拒否');
  });

  it('有効な編集用の招待を受け取れば、閲覧者から編集者になる', async () => {
    const upgrade = await createClient('upgrade', { user: 'rules-upgrade' });
    await join(upgrade, viewInvite);
    expect(await fetchRole(upgrade, sid)).toBe('viewer');
    await join(upgrade, editInvite);
    expect(await fetchRole(upgrade, sid)).toBe('editor');
    await upgrade.dispose();
  });
});

describe('再読み込みしてもオーナーにならない（#31-1）', () => {
  it('端末に保存した内容を書き換えても、役割はサーバーの文書で決まる', async () => {
    // 現行は、保存したセッションの ownerId を「自分の ID」として使うため、オーナーになる。
    const persisted = { spaceId: sid, role: 'owner', currentUserId: owner.uid, isOwner: true };
    // 同じ利用者が、新しい端末（新しいアプリのインスタンス）で開き直す。
    const reloaded = await createClient('viewer-reloaded', { user: 'rules-viewer' });
    expect(reloaded.uid).toBe(viewer.uid);
    const session = await SpaceSession.open(reloaded, persisted.spaceId);
    expect(session.role).toBe('viewer');
    expect(() => session.dispatch({ type: 'deletePart', id: P1 })).toThrow('read only');
    // 画面の確認を迂回しても、ルールが拒否する。
    expect(await attempt(() => deleteDoc(partRef(reloaded, sid, P1)))).toBe('拒否');
    expect(await attempt(() => updateDoc(spaceRef(reloaded, sid), { ownerUid: reloaded.uid }))).toBe('拒否');
    expect(await attempt(() => getDocs(collection(reloaded.db, 'spaces', sid, 'invites')))).toBe('拒否');
    session.close();
    await reloaded.dispose();
  });

  it('招待で匿名参加した利用者も、役割は招待のとおりになる', async () => {
    await join(anonymous, viewInvite);
    expect(await fetchRole(anonymous, sid)).toBe('viewer');
    expect(await attempt(() => touch(anonymous, P0))).toBe('拒否');
  });
});

describe('書き込みの内容の検査', () => {
  it('他人の ID を updatedBy にできない（現行の lastUpdatedBy は常にオーナー）', async () => {
    expect(await attempt(() => updateDoc(partRef(editor, sid, P0), {
      name: 'x', rev: increment(1), updatedBy: owner.uid, updatedAt: serverTimestamp(),
    }))).toBe('拒否');
  });

  it('古い版番号を値で書くと拒否され、increment は通る', async () => {
    const rev = (await getDoc(partRef(editor, sid, P0))).data()!.rev as number;
    const write = (value: unknown) => updateDoc(partRef(editor, sid, P0), { name: 'v', rev: value, updatedBy: editor.uid, updatedAt: serverTimestamp() });
    expect(await attempt(() => write(rev))).toBe('拒否');
    expect(await attempt(() => write(rev + 2))).toBe('拒否');
    expect(await attempt(() => write(rev + 1))).toBe('許可');
    expect(await attempt(() => write(increment(1)))).toBe('許可');
  });

  it('削除済みパーツを、一部の項目だけで復活させられない', async () => {
    const id = 'part_deleted';
    expect(await attempt(() => setDoc(partRef(editor, sid, id), {
      name: '復活', rev: increment(1), updatedBy: editor.uid, updatedAt: serverTimestamp(),
    }, { merge: true }))).toBe('拒否');
  });

  it('版の確認は協調のための仕組みで、編集者は increment で回避できる', async () => {
    // 権限の境界ではないことを、結果として残す。
    expect(await attempt(() => touch(editor, P0))).toBe('許可');
  });
});

describe('一覧', () => {
  it('自分のスペースだけが一覧に出る', async () => {
    expect((await listMySpaces(owner)).map((s) => [s.id, s.role])).toEqual([[sid, 'owner']]);
    expect((await listMySpaces(editor)).map((s) => [s.id, s.role])).toEqual([[sid, 'editor']]);
    expect(await listMySpaces(stranger)).toEqual([]);
  });

  it('全スペースや、他人の参加情報は検索できない', async () => {
    expect(await attempt(() => getDocs(collection(stranger.db, 'spaces')))).toBe('拒否');
    expect(await attempt(() => getDocs(query(collection(stranger.db, 'spaces'), where('ownerUid', '==', owner.uid))))).toBe('拒否');
    expect(await attempt(() => getDocs(collectionGroup(stranger.db, 'members')))).toBe('拒否');
    expect(await attempt(() => getDocs(query(collectionGroup(stranger.db, 'members'), where('uid', '==', editor.uid))))).toBe('拒否');
  });
});

describe('ルールだけでは防げない点（#22 の入力）', () => {
  it('親の文書だけが消えると、ID を知る人が作り直して、残ったパーツを読める', async () => {
    const target = randomToken();
    await seed(owner, target, makeBoard(2, 0), PER_PART);
    const former = await createClient('former', { user: 'rules-former' });
    expect(await attempt(() => getDocs(collection(former.db, 'spaces', target, 'parts')))).toBe('拒否');
    // ルールを通らない経路（管理用の権限）で、親の文書だけを消す。下の文書は残る。
    const response = await fetch(
      `http://${HOST}:${FIRESTORE_PORT}/v1/projects/${PROJECT_ID}/databases/(default)/documents/spaces/${target}`,
      { method: 'DELETE', headers: { Authorization: 'Bearer owner' } },
    );
    expect(response.ok).toBe(true);
    await setDoc(spaceRef(former, target), { name: '作り直し', ownerUid: former.uid, importState: 'ready', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    expect((await getDocs(collection(former.db, 'spaces', target, 'parts'))).size).toBe(2);
    await former.dispose();
  });

  it('参加者を外しても招待が有効なら参加し直せる。招待を取り消すと参加できない', async () => {
    const target = await createClient('rejoin', { user: 'rules-rejoin' });
    const invite = await createInvite(owner, sid, 'editor');
    await join(target, invite);
    const remove = () => deleteDoc(doc(owner.db, 'spaces', sid, 'members', target.uid));
    await remove();
    expect(await attempt(() => join(target, invite))).toBe('許可');
    await remove();
    await deleteDoc(doc(owner.db, 'spaces', sid, 'invites', invite.token));
    expect(await attempt(() => join(target, invite))).toBe('拒否');
    await target.dispose();
  });
});

describe('権限を外した後の、開いたままの購読', () => {
  // エミュレータでの観察。本番で同じになるかは確認していない。
  const observe = async (name: string, change: (c: Client) => Promise<unknown>) => {
    const target = await createClient(name, { user: name });
    await join(target, await createInvite(owner, sid, 'editor'));
    let latest = '';
    let error = '';
    const stop = onSnapshot(partRef(target, sid, P0), (snap) => (latest = snap.data()?.name), (e) => (error = e.code));
    await new Promise((r) => setTimeout(r, 500));
    await change(target);
    await new Promise((r) => setTimeout(r, 500));
    await updateDoc(partRef(owner, sid, P0), { name: `after-${name}`, rev: increment(1), updatedBy: owner.uid, updatedAt: serverTimestamp() });
    await new Promise((r) => setTimeout(r, 1500));
    stop();
    const write = await attempt(() => touch(target, P0));
    const read = await attempt(() => getDocs(collection(target.db, 'spaces', sid, 'parts')));
    await target.dispose();
    return { receivedAfterChange: latest === `after-${name}`, listenerError: error, write, read };
  };

  const results: Record<string, unknown> = {};
  afterAll(() => {
    writeFileSync(new URL('../bench/results/rules-revocation.json', import.meta.url), `${JSON.stringify(results, null, 1)}\n`);
  });

  it('参加者から外すと、書き込みと新しい読み取りは拒否される', async () => {
    const result = await observe('removed-member', (c) => deleteDoc(doc(owner.db, 'spaces', sid, 'members', c.uid)));
    results['参加者から外す'] = result;
    expect(result.write).toBe('拒否');
    expect(result.read).toBe('拒否');
  });

  it('閲覧者に下げると、書き込みは拒否される', async () => {
    const result = await observe('downgraded-member', (c) => updateDoc(doc(owner.db, 'spaces', sid, 'members', c.uid), { role: 'viewer' }));
    results['閲覧者に下げる'] = result;
    expect(result.write).toBe('拒否');
    expect(result.read).toBe('許可');
  });

  it('本人が退出すると、読み取りも拒否される', async () => {
    const result = await observe('left-member', (c) => leave(c, sid));
    results['本人が退出'] = result;
    expect(result.read).toBe('拒否');
  });
});
