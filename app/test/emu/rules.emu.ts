// Firestore ルール（app/firestore.rules）のテスト。UI の制御を通さず SDK から直接読み書きして確認する。
import { createUserWithEmailAndPassword } from 'firebase/auth';
import {
  FieldPath,
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SpaceSession,
  checksDocRef,
  createInvite,
  createSpace,
  deleteSpace,
  encodePartForFirestore,
  fetchRole,
  inviteDocRef,
  joinWithInvite,
  leaveSpace,
  listMySpaces,
  memberDocRef,
  memosDocRef,
  openFirestoreSpace,
  partDocRef,
  randomToken,
  removeMember,
  revokeInvite,
  spaceDocRef,
  trashExpireTimestamp,
  type InviteInfo,
} from '@/data';
import { CubeType } from '@/domain';
import { clearEmulatorData, createEmuClient, makeEmuBoard, makeEmuPart, type EmuClient } from './emulator';

let owner: EmuClient;
let editor: EmuClient;
let viewer: EmuClient;
let stranger: EmuClient;
let anonymous: EmuClient;
let nobody: EmuClient;
let sid: string;
let editInvite: InviteInfo;
let viewInvite: InviteInfo;

const board = makeEmuBoard(4, 2);
const P0 = board.parts[0]!.id;
const P1 = board.parts[1]!.id;

type Verdict = '許可' | '拒否';

async function attempt(run: () => Promise<unknown>): Promise<Verdict> {
  try {
    await run();
    return '許可';
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return '拒否';
    throw error;
  }
}

beforeAll(async () => {
  await clearEmulatorData();
  owner = await createEmuClient('owner', { user: 'rules-owner' });
  editor = await createEmuClient('editor', { user: 'rules-editor' });
  viewer = await createEmuClient('viewer', { user: 'rules-viewer' });
  stranger = await createEmuClient('stranger', { user: 'rules-stranger' });
  anonymous = await createEmuClient('anonymous');
  nobody = await createEmuClient('nobody', { signIn: false });

  sid = await createSpace(owner.db, owner.authState(), 'ルール検証スペース', board);
  editInvite = await createInvite(owner.db, owner.uid, sid, 'editor');
  viewInvite = await createInvite(owner.db, owner.uid, sid, 'viewer');
  await joinWithInvite(editor.db, editor.uid, sid, editInvite.token, 'editor');
  await joinWithInvite(viewer.db, viewer.uid, sid, viewInvite.token, 'viewer');
});

afterAll(async () => {
  for (const c of [owner, editor, viewer, stranger, anonymous, nobody]) {
    await c.dispose();
  }
});

const touchPart = (c: EmuClient, partId: string) =>
  updateDoc(partDocRef(c.db, sid, partId), {
    name: `updated by ${c.name}`,
    rev: increment(1),
    updatedBy: c.uid,
    updatedAt: serverTimestamp(),
  });

const createRawPart = (c: EmuClient, n: number, trashed = false) => {
  const part = makeEmuPart(n, { spaceId: sid });
  return setDoc(partDocRef(c.db, sid, part.id), {
    ...encodePartForFirestore(part),
    deletedAt: trashed ? serverTimestamp() : null,
    expireAt: trashed ? trashExpireTimestamp() : null,
    rev: 1,
    updatedBy: c.uid,
    updatedAt: serverTimestamp(),
  });
};

describe('役割ごとの許可と拒否', () => {
  const columns = () => [owner, editor, viewer, stranger, nobody] as const;

  const operations: [string, (c: EmuClient, n: number) => Promise<unknown>, [Verdict, Verdict, Verdict, Verdict, Verdict]][] = [
    ['スペースの情報を読む', (c) => getDoc(spaceDocRef(c.db, sid)), ['許可', '許可', '許可', '拒否', '拒否']],
    ['パーツを読む', (c) => getDocs(collection(c.db, 'spaces', sid, 'parts')), ['許可', '許可', '許可', '拒否', '拒否']],
    ['メモを読む', (c) => getDoc(memosDocRef(c.db, sid)), ['許可', '許可', '許可', '拒否', '拒否']],
    ['配線チェックを読む', (c) => getDoc(checksDocRef(c.db, sid)), ['許可', '許可', '許可', '拒否', '拒否']],
    ['パーツを追加する', (c, n) => createRawPart(c, 500 + n), ['許可', '許可', '拒否', '拒否', '拒否']],
    ['パーツを更新する', (c) => touchPart(c, P0), ['許可', '許可', '拒否', '拒否', '拒否']],
    [
      'アクティブなパーツを直接削除する（ソフト削除なし）',
      async (c, n) => {
        await createRawPart(owner, 600 + n, false);
        await deleteDoc(partDocRef(c.db, sid, makeEmuPart(600 + n).id));
      },
      ['許可', '拒否', '拒否', '拒否', '拒否'],
    ],
    [
      'ごみ箱内のパーツを完全削除する',
      async (c, n) => {
        await createRawPart(owner, 700 + n, true);
        await deleteDoc(partDocRef(c.db, sid, makeEmuPart(700 + n).id));
      },
      ['許可', '許可', '拒否', '拒否', '拒否'],
    ],
    [
      'メモを書く',
      (c) =>
        updateDoc(
          memosDocRef(c.db, sid),
          new FieldPath('memos', '9'),
          'メモ更新',
          new FieldPath('rev'),
          increment(1),
          new FieldPath('updatedBy'),
          c.uid,
          new FieldPath('updatedAt'),
          serverTimestamp(),
        ),
      ['許可', '許可', '拒否', '拒否', '拒否'],
    ],
    [
      '配線チェックを書く',
      (c) =>
        updateDoc(
          checksDocRef(c.db, sid),
          new FieldPath('checked', `${P0}:row-0-0`),
          true,
          new FieldPath('rev'),
          increment(1),
          new FieldPath('updatedBy'),
          c.uid || 'x',
          new FieldPath('updatedAt'),
          serverTimestamp(),
        ),
      ['許可', '許可', '拒否', '拒否', '拒否'],
    ],
    [
      'スペース名を変える',
      (c) =>
        updateDoc(spaceDocRef(c.db, sid), {
          name: '改名テスト',
          rev: increment(1),
          updatedBy: c.uid,
          updatedAt: serverTimestamp(),
        }),
      ['許可', '拒否', '拒否', '拒否', '拒否'],
    ],
    [
      'ownerUid を変える',
      (c) =>
        updateDoc(spaceDocRef(c.db, sid), {
          ownerUid: c.uid === owner.uid ? 'someone-else' : c.uid || 'x',
          rev: increment(1),
          updatedBy: c.uid,
          updatedAt: serverTimestamp(),
        }),
      ['拒否', '拒否', '拒否', '拒否', '拒否'],
    ],
    [
      '同じ ID でスペースを上書き作成する',
      (c) =>
        setDoc(spaceDocRef(c.db, sid), {
          name: '乗っ取り',
          ownerUid: c.uid || 'x',
          state: 'ready',
          deletedAt: null,
          rev: 1,
          updatedBy: c.uid || 'x',
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        }),
      ['拒否', '拒否', '拒否', '拒否', '拒否'],
    ],
    ['スペースの文書を直接削除する', (c) => deleteDoc(spaceDocRef(c.db, sid)), ['拒否', '拒否', '拒否', '拒否', '拒否']],
    [
      '招待を作る',
      (c) =>
        setDoc(inviteDocRef(c.db, sid, randomToken()), {
          role: 'editor',
          expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
          revokedAt: null,
          createdBy: c.uid || 'x',
          createdAt: serverTimestamp(),
        }),
      ['許可', '拒否', '拒否', '拒否', '拒否'],
    ],
    ['招待を読む', (c) => getDoc(inviteDocRef(c.db, sid, editInvite.token)), ['許可', '拒否', '拒否', '拒否', '拒否']],
    ['招待の一覧を取る', (c) => getDocs(collection(c.db, 'spaces', sid, 'invites')), ['許可', '拒否', '拒否', '拒否', '拒否']],
    ['参加者の一覧を取る', (c) => getDocs(collection(c.db, 'spaces', sid, 'members')), ['許可', '拒否', '拒否', '拒否', '拒否']],
    [
      '他人を参加させる',
      (c) =>
        setDoc(memberDocRef(c.db, sid, 'someone-else'), {
          uid: 'someone-else',
          role: 'editor',
          inviteId: editInvite.token,
          joinedAt: serverTimestamp(),
        }),
      ['拒否', '拒否', '拒否', '拒否', '拒否'],
    ],
  ];

  it.each(operations)('%s', async (_label, run, expected) => {
    const actual: Verdict[] = [];
    for (const i of [4, 3, 2, 1, 0]) {
      actual[i] = await attempt(() => run(columns()[i]!, i));
    }
    expect(actual).toEqual(expected);
  });
});

describe('招待と権限昇格の禁止（#22）', () => {
  it('閲覧者は role を直接書き換えられず、閲覧用招待で編集者になれない', async () => {
    expect(await attempt(() => updateDoc(memberDocRef(viewer.db, sid, viewer.uid), { role: 'editor' }))).toBe('拒否');
    expect(await attempt(() => joinWithInvite(viewer.db, viewer.uid, sid, viewInvite.token, 'editor'))).toBe('拒否');
    expect(await attempt(() => joinWithInvite(stranger.db, stranger.uid, sid, viewInvite.token, 'editor'))).toBe('拒否');
  });

  it('存在しない・期限切れ・取り消した招待では参加できない', async () => {
    expect(await attempt(() => joinWithInvite(stranger.db, stranger.uid, sid, randomToken(), 'viewer'))).toBe('拒否');

    const expired = await createInvite(owner.db, owner.uid, sid, 'viewer', -1000);
    expect(await attempt(() => joinWithInvite(stranger.db, stranger.uid, sid, expired.token, 'viewer'))).toBe('拒否');

    const revoked = await createInvite(owner.db, owner.uid, sid, 'viewer');
    await revokeInvite(owner.db, sid, revoked.token);
    expect(await attempt(() => joinWithInvite(stranger.db, stranger.uid, sid, revoked.token, 'viewer'))).toBe('拒否');
  });

  it('参加者を外すと招待も同時に取り消され、再参加できなくなる', async () => {
    const guest = await createEmuClient('removed', { user: 'rules-removed' });
    const invite = await createInvite(owner.db, owner.uid, sid, 'editor');
    await joinWithInvite(guest.db, guest.uid, sid, invite.token, 'editor');
    expect(await fetchRole(guest.db, guest.uid, sid)).toBe('editor');

    await removeMember(owner.db, sid, guest.uid);
    expect(await fetchRole(guest.db, guest.uid, sid)).toBeNull();
    expect(await attempt(() => joinWithInvite(guest.db, guest.uid, sid, invite.token, 'editor'))).toBe('拒否');
    await guest.dispose();
  });
});

describe('再読み込みしてもオーナーにならない（#31-1）', () => {
  it('端末内の記録を偽装してもサーバー文書だけで権限が決まる', async () => {
    const reloaded = await createEmuClient('viewer-reloaded', { user: 'rules-viewer' });
    expect(reloaded.uid).toBe(viewer.uid);

    const session = await SpaceSession.open(openFirestoreSpace(reloaded.db, reloaded.uid, sid));
    expect(session.role).toBe('viewer');
    expect(session.canEdit).toBe(false);
    expect(() => session.dispatch({ type: 'deletePart', id: P1 })).toThrow('閲覧専用');
    expect(await attempt(() => touchPart(reloaded, P1))).toBe('拒否');
    session.close();
    await reloaded.dispose();
  });

  it('匿名ログインで招待参加しても権限は招待に従う', async () => {
    await joinWithInvite(anonymous.db, anonymous.uid, sid, viewInvite.token, 'viewer');
    expect(await fetchRole(anonymous.db, anonymous.uid, sid)).toBe('viewer');
    expect(await attempt(() => touchPart(anonymous, P0))).toBe('拒否');
  });
});

describe('データ検証・ソフト削除遷移・削除済みスペース', () => {
  it('updatedBy の偽装・不正な rev・範囲外パラメータ・ごみ箱内パーツの編集を拒否する', async () => {
    expect(
      await attempt(() =>
        updateDoc(partDocRef(editor.db, sid, P0), {
          name: '偽装',
          rev: increment(1),
          updatedBy: owner.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');

    const snap = await getDoc(partDocRef(editor.db, sid, P0));
    const currentRev = snap.data()!.rev as number;
    expect(
      await attempt(() =>
        updateDoc(partDocRef(editor.db, sid, P0), {
          name: '古い版',
          rev: currentRev,
          updatedBy: editor.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');
    expect(
      await attempt(() =>
        updateDoc(partDocRef(editor.db, sid, P0), {
          name: '正しい版',
          rev: currentRev + 1,
          updatedBy: editor.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('許可');

    // 範囲外のキューブ固有パラメータを拒否する
    const badCounter = makeEmuPart(910, { spaceId: sid, cubeType: CubeType.counter });
    expect(
      await attempt(() =>
        setDoc(partDocRef(editor.db, sid, badCounter.id), {
          ...encodePartForFirestore(badCounter),
          targetCount: 999,
          deletedAt: null,
          expireAt: null,
          rev: 1,
          updatedBy: editor.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');

    // ごみ箱に入れたパーツへの通常編集は拒否し、復元のみ許可する
    const trashTarget = makeEmuPart(911, { spaceId: sid });
    await createRawPart(editor, 911, true);
    expect(await attempt(() => touchPart(editor, trashTarget.id))).toBe('拒否');
    expect(
      await attempt(() =>
        updateDoc(partDocRef(editor.db, sid, trashTarget.id), {
          deletedAt: null,
          expireAt: null,
          rev: increment(1),
          updatedBy: editor.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('許可');
  });

  it('スペース削除後は同じ ID の作り直しや読み書きを拒否し、一覧からも消える', async () => {
    const tempOwner = await createEmuClient('del-owner', { user: 'rules-del-owner' });
    const tempSid = await createSpace(tempOwner.db, tempOwner.authState(), '消すスペース', makeEmuBoard(2, 1));
    const inv = await createInvite(tempOwner.db, tempOwner.uid, tempSid, 'editor');
    await joinWithInvite(stranger.db, stranger.uid, tempSid, inv.token, 'editor');
    expect(await attempt(() => deleteDoc(checksDocRef(stranger.db, tempSid)))).toBe('拒否');

    await deleteSpace(tempOwner.db, tempOwner.uid, tempSid);
    expect(await fetchRole(tempOwner.db, tempOwner.uid, tempSid)).toBeNull();
    expect((await listMySpaces(tempOwner.db, tempOwner.uid)).map((s) => s.id)).not.toContain(tempSid);
    expect(await attempt(() => getDoc(spaceDocRef(tempOwner.db, tempSid)))).toBe('拒否');
    expect(await attempt(() => getDoc(checksDocRef(tempOwner.db, tempSid)))).toBe('拒否');
    expect(
      await attempt(() =>
        setDoc(spaceDocRef(stranger.db, tempSid), {
          name: '跡地乗っ取り',
          ownerUid: stranger.uid,
          state: 'ready',
          deletedAt: null,
          rev: 1,
          updatedBy: stranger.uid,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');

    await tempOwner.dispose();
  });

  it('配線チェックの不正更新・削除権限・旧パス拒否・一覧のアクセス制御が守られる（J7 案A）', async () => {
    // 閲覧者による作成・削除や、編集者による削除・偽装更新を拒否する
    expect(
      await attempt(() =>
        setDoc(checksDocRef(viewer.db, sid), {
          checked: { [`${P0}:row-0-0`]: true },
          rev: 1,
          updatedBy: viewer.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');
    expect(await attempt(() => deleteDoc(checksDocRef(viewer.db, sid)))).toBe('拒否');
    expect(await attempt(() => deleteDoc(checksDocRef(editor.db, sid)))).toBe('拒否');

    const currentRev = (await getDoc(checksDocRef(editor.db, sid))).data()!.rev as number;
    expect(
      await attempt(() =>
        updateDoc(checksDocRef(editor.db, sid), {
          checked: { [`${P0}:row-0-0`]: true },
          rev: currentRev + 1,
          updatedBy: owner.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');
    expect(
      await attempt(() =>
        updateDoc(checksDocRef(editor.db, sid), {
          checked: { [`${P0}:row-0-0`]: true },
          rev: currentRev,
          updatedBy: editor.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');
    expect(
      await attempt(() =>
        updateDoc(checksDocRef(editor.db, sid), {
          checked: { [`${P0}:row-0-0`]: true },
          rev: currentRev + 2,
          updatedBy: editor.uid,
          updatedAt: serverTimestamp(),
        }),
      ),
    ).toBe('拒否');

    // 旧パス users/{uid}/checks/{sid} への読み書きは拒否される
    const legacyRef = doc(editor.db, 'users', editor.uid, 'checks', sid);
    expect(
      await attempt(() => setDoc(legacyRef, { checked: { 'part-0:row-0-0': true }, updatedAt: serverTimestamp() })),
    ).toBe('拒否');
    expect(await attempt(() => getDoc(legacyRef))).toBe('拒否');

    // 削除専用テスト用スペースでオーナーによる data/checks 削除のみ許可されることも確かめる
    const checkDelOwner = await createEmuClient('check-del-owner', { user: 'rules-check-del-owner' });
    const checkDelSid = await createSpace(checkDelOwner.db, checkDelOwner.authState(), 'チェック削除検証', makeEmuBoard(1, 0));
    expect(await attempt(() => deleteDoc(checksDocRef(checkDelOwner.db, checkDelSid)))).toBe('許可');
    await checkDelOwner.dispose();

    // spaces / collectionGroup('members') 一覧は本人のみに限る
    expect(await attempt(() => getDocs(collection(stranger.db, 'spaces')))).toBe('拒否');
    expect(
      await attempt(() => getDocs(query(collection(stranger.db, 'spaces'), where('ownerUid', '==', owner.uid)))),
    ).toBe('拒否');
    expect(await attempt(() => getDocs(collectionGroup(stranger.db, 'members')))).toBe('拒否');
    expect(
      await attempt(() => getDocs(query(collectionGroup(stranger.db, 'members'), where('uid', '==', editor.uid)))),
    ).toBe('拒否');
    expect((await listMySpaces(editor.db, editor.uid)).map((s) => s.id)).toContain(sid);
    await leaveSpace(anonymous.db, anonymous.uid, sid);
  });
});

describe('J3: 新規スペース作成は Google ログインに限る', () => {
  const rawCreateSpace = (c: EmuClient, uidOverride?: string) => {
    const uid = uidOverride ?? (c.uid || 'x');
    return setDoc(spaceDocRef(c.db, randomToken()), {
      name: 'J3直接作成テスト',
      ownerUid: uid,
      state: 'ready',
      deletedAt: null,
      rev: 1,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  };

  it('Google ログインのみスペースを作成でき、匿名・未ログイン・メール認証は拒否される', async () => {
    expect(await attempt(() => rawCreateSpace(owner))).toBe('許可');
    expect(await attempt(() => rawCreateSpace(anonymous))).toBe('拒否');
    expect(await attempt(() => rawCreateSpace(nobody))).toBe('拒否');

    const pwClient = await createEmuClient('email-pw', { signIn: false });
    try {
      const cred = await createUserWithEmailAndPassword(pwClient.auth, 'pw-user@example.test', 'password-123');
      expect(await attempt(() => rawCreateSpace(pwClient, cred.user.uid))).toBe('拒否');
    } finally {
      await pwClient.dispose();
    }

    await expect(createSpace(anonymous.db, anonymous.authState(), '匿名スペース作成')).rejects.toThrow(
      '新規スペースの作成には Google ログインが必要です。',
    );
  });

  it('匿名ログインでも招待での参加（閲覧・編集）・一覧・退出は許可され、作成だけは拒否される', async () => {
    const anonGuest = await createEmuClient('j3-anon-guest');
    try {
      // 閲覧者として招待参加
      expect(await attempt(() => joinWithInvite(anonGuest.db, anonGuest.uid, sid, viewInvite.token, 'viewer'))).toBe(
        '許可',
      );
      expect(await fetchRole(anonGuest.db, anonGuest.uid, sid)).toBe('viewer');
      expect((await listMySpaces(anonGuest.db, anonGuest.uid)).map((s) => s.id)).toContain(sid);
      expect(await attempt(() => getDoc(spaceDocRef(anonGuest.db, sid)))).toBe('許可');
      expect(await attempt(() => getDocs(collection(anonGuest.db, 'spaces', sid, 'parts')))).toBe('許可');
      expect(await attempt(() => getDoc(memosDocRef(anonGuest.db, sid)))).toBe('許可');
      expect(await attempt(() => getDoc(checksDocRef(anonGuest.db, sid)))).toBe('許可');
      expect(await attempt(() => touchPart(anonGuest, P0))).toBe('拒否');
      expect(
        await attempt(() =>
          updateDoc(
            memosDocRef(anonGuest.db, sid),
            new FieldPath('memos', '10'),
            '閲覧者メモ',
            new FieldPath('rev'),
            increment(1),
            new FieldPath('updatedBy'),
            anonGuest.uid,
            new FieldPath('updatedAt'),
            serverTimestamp(),
          ),
        ),
      ).toBe('拒否');
      expect(
        await attempt(() =>
          updateDoc(
            checksDocRef(anonGuest.db, sid),
            new FieldPath('checked', `${P0}:row-0-1`),
            true,
            new FieldPath('rev'),
            increment(1),
            new FieldPath('updatedBy'),
            anonGuest.uid,
            new FieldPath('updatedAt'),
            serverTimestamp(),
          ),
        ),
      ).toBe('拒否');

      // 編集者招待に入り直し、編集権限を持ちつつ新規スペース作成と改名は拒否される
      expect(await attempt(() => joinWithInvite(anonGuest.db, anonGuest.uid, sid, editInvite.token, 'editor'))).toBe(
        '許可',
      );
      expect(await fetchRole(anonGuest.db, anonGuest.uid, sid)).toBe('editor');
      expect(await attempt(() => createRawPart(anonGuest, 810))).toBe('許可');
      expect(await attempt(() => touchPart(anonGuest, P0))).toBe('許可');
      expect(
        await attempt(() =>
          updateDoc(
            memosDocRef(anonGuest.db, sid),
            new FieldPath('memos', '11'),
            '匿名編集メモ',
            new FieldPath('rev'),
            increment(1),
            new FieldPath('updatedBy'),
            anonGuest.uid,
            new FieldPath('updatedAt'),
            serverTimestamp(),
          ),
        ),
      ).toBe('許可');
      expect(
        await attempt(() =>
          updateDoc(
            checksDocRef(anonGuest.db, sid),
            new FieldPath('checked', `${P0}:row-0-1`),
            true,
            new FieldPath('rev'),
            increment(1),
            new FieldPath('updatedBy'),
            anonGuest.uid,
            new FieldPath('updatedAt'),
            serverTimestamp(),
          ),
        ),
      ).toBe('許可');
      expect(
        await attempt(() =>
          updateDoc(spaceDocRef(anonGuest.db, sid), {
            name: '匿名改名',
            rev: increment(1),
            updatedBy: anonGuest.uid,
            updatedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');
      expect(await attempt(() => rawCreateSpace(anonGuest))).toBe('拒否');

      await leaveSpace(anonGuest.db, anonGuest.uid, sid);
      expect(await fetchRole(anonGuest.db, anonGuest.uid, sid)).toBeNull();
    } finally {
      await anonGuest.dispose();
    }
  });
});
