// Firestore ルール（app/firestore.rules）のテスト。UI の制御を通さず SDK から直接読み書きして確認する。
import { createUserWithEmailAndPassword } from 'firebase/auth';
import {
  FieldPath,
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  InviteRevocationError,
  SpaceSession,
  checksDocRef,
  createInvite,
  createSpace,
  deleteSpace,
  encodePartForFirestore,
  fetchRole,
  inviteDocRef,
  inviteUsageDocRef,
  joinWithInvite,
  leaveSpace,
  listMembers,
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
  transferSpaceOwnership,
  updateMemberRole,
  type InviteInfo,
} from '@/data';
import { CubeType, type CubeTypeId } from '@/domain';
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

describe('オーナー譲渡', () => {
  it('参加者に譲渡し、旧オーナーの編集権と招待を保つ', async () => {
    const board = makeEmuBoard(1, 0);
    const spaceId = await createSpace(owner.db, owner.authState(), '譲渡スペース', board);
    const invite = await createInvite(owner.db, owner.uid, spaceId, 'viewer');
    await joinWithInvite(anonymous.db, anonymous.uid, spaceId, invite.token, 'viewer');
    const former = openFirestoreSpace(owner.db, owner.uid, spaceId);
    const next = openFirestoreSpace(anonymous.db, anonymous.uid, spaceId);
    try {
      await Promise.all([former.ready, next.ready]);
      await transferSpaceOwnership(owner.db, { spaceId, ownerUid: owner.uid, memberUid: anonymous.uid });
      await vi.waitFor(() => {
        expect(former.role()).toBe('editor');
        expect(next.role()).toBe('owner');
      });
      expect(await fetchRole(owner.db, owner.uid, spaceId)).toBe('editor');
      expect(await fetchRole(anonymous.db, anonymous.uid, spaceId)).toBe('owner');
      expect((await listMySpaces(owner.db, owner.uid)).find((space) => space.id === spaceId)?.role).toBe('editor');
      expect((await listMySpaces(anonymous.db, anonymous.uid)).find((space) => space.id === spaceId)?.role).toBe('owner');
      expect(await attempt(() => getDoc(inviteDocRef(owner.db, spaceId, invite.token)))).toBe('拒否');
      expect((await getDoc(inviteDocRef(anonymous.db, spaceId, invite.token))).data()?.revokedAt).toBeNull();
      await joinWithInvite(stranger.db, stranger.uid, spaceId, invite.token, 'viewer');
      expect(await fetchRole(stranger.db, stranger.uid, spaceId)).toBe('viewer');

      await transferSpaceOwnership(anonymous.db, { spaceId, ownerUid: anonymous.uid, memberUid: owner.uid });
      const formerMember = (await getDoc(memberDocRef(owner.db, spaceId, anonymous.uid))).data();
      expect(formerMember).toMatchObject({ role: 'editor', inviteId: invite.token });
    } finally {
      former.close();
      next.close();
    }
  });

  it('譲渡と旧オーナーの編集者登録が揃い、移譲先が既存参加者の場合だけ許可する', async () => {
    const spaceId = await createSpace(owner.db, owner.authState(), '譲渡ルール検証', makeEmuBoard(1, 0));
    const invite = await createInvite(owner.db, owner.uid, spaceId, 'viewer');
    await joinWithInvite(viewer.db, viewer.uid, spaceId, invite.token, 'viewer');

    const change = (actor: EmuClient, ownerUid: string) => ({
      ownerUid, rev: increment(1), updatedBy: actor.uid, updatedAt: serverTimestamp(),
    });
    const membership = { uid: owner.uid, role: 'editor', joinedAt: serverTimestamp() };
    const oldMember = memberDocRef(owner.db, spaceId, owner.uid);
    const space = spaceDocRef(owner.db, spaceId);

    expect(await attempt(() => updateDoc(spaceDocRef(viewer.db, spaceId), change(viewer, viewer.uid)))).toBe('拒否');
    expect(await attempt(() => setDoc(oldMember, membership))).toBe('拒否');
    expect(await attempt(() => updateDoc(space, change(owner, viewer.uid)))).toBe('拒否');

    for (const patch of [
      change(owner, stranger.uid),
      { ...change(owner, viewer.uid), name: '同時改名' },
      { ...change(owner, viewer.uid), deletedAt: serverTimestamp() },
      { ...change(owner, viewer.uid), rev: increment(2) },
      { ...change(owner, viewer.uid), updatedBy: viewer.uid },
    ]) {
      const batch = writeBatch(owner.db);
      batch.set(oldMember, membership);
      batch.update(space, patch);
      expect(await attempt(() => batch.commit())).toBe('拒否');
    }
    expect(await fetchRole(owner.db, owner.uid, spaceId)).toBe('owner');
    expect((await getDoc(oldMember)).exists()).toBe(false);
  });
});

const touchPart = (c: EmuClient, partId: string) =>
  updateDoc(partDocRef(c.db, sid, partId), {
    name: `updated by ${c.name}`,
    rev: increment(1),
    updatedBy: c.uid,
    updatedAt: serverTimestamp(),
  });

const createRawPart = (c: EmuClient, n: number, trashed = false, cubeType: CubeTypeId = CubeType.footSwitch) => {
  const part = makeEmuPart(n, { spaceId: sid, cubeType });
  return setDoc(partDocRef(c.db, sid, part.id), {
    ...encodePartForFirestore(part),
    deletedAt: trashed ? serverTimestamp() : null,
    expireAt: trashed ? trashExpireTimestamp() : null,
    rev: 1,
    updatedBy: c.uid,
    updatedAt: serverTimestamp(),
  });
};

it('旧項目を含むパーツの作成と更新を拒否する', async () => {
  const part = makeEmuPart(989, { spaceId: sid });
  const data = {
    ...encodePartForFirestore(part), deletedAt: null, expireAt: null,
    rev: 1, updatedBy: editor.uid, updatedAt: serverTimestamp(), initialDisabled: false,
  };
  expect(await attempt(() => setDoc(partDocRef(editor.db, sid, part.id), data))).toBe('拒否');
  expect(await attempt(() => updateDoc(partDocRef(editor.db, sid, P0), {
    initialDisabled: false, rev: increment(1), updatedBy: editor.uid, updatedAt: serverTimestamp(),
  }))).toBe('拒否');
});

it.each([
  CubeType.footSwitch,
  CubeType.footSwitchB,
  CubeType.accessSwitch,
  CubeType.arksDecoy,
  CubeType.messagePack,
  CubeType.teleporter,
  CubeType.transferGate,
].map((cubeType, index) => [cubeType, 990 + index] as const))('%s を保存・更新できる', async (cubeType, index) => {
  await createRawPart(editor, index, false, cubeType);
  const ref = partDocRef(editor.db, sid, makeEmuPart(index, { spaceId: sid, cubeType }).id);
  await touchPart(editor, ref.id);
  expect((await getDoc(ref)).data()).toMatchObject({ cubeType, rev: 2 });
});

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
    [
      '招待使用履歴を読む',
      (c) => getDoc(inviteUsageDocRef(c.db, sid, editor.uid, editInvite.token)),
      ['許可', '拒否', '拒否', '拒否', '拒否'],
    ],
    [
      '招待使用履歴の一覧を取る',
      (c) => getDocs(collection(c.db, 'spaces', sid, 'inviteUsages')),
      ['許可', '拒否', '拒否', '拒否', '拒否'],
    ],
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

describe('参加者の削除・降格と使用済み招待の追跡・失効（#72・#73）', () => {
  it('#72: 閲覧者に降格すると使用していた編集者招待が失効し、再参加で編集者に戻れない', async () => {
    const targetSid = await createSpace(owner.db, owner.authState(), '#72検証スペース', makeEmuBoard(2, 1));
    const guest = await createEmuClient('demoted-72', { user: 'rules-demoted-72' });
    try {
      const editInv = await createInvite(owner.db, owner.uid, targetSid, 'editor');
      await joinWithInvite(guest.db, guest.uid, targetSid, editInv.token, 'editor');
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBe('editor');
      expect(
        await attempt(() =>
          updateDoc(partDocRef(guest.db, targetSid, 'part-0'), {
            name: '降格前編集',
            rev: increment(1),
            updatedBy: guest.uid,
            updatedAt: serverTimestamp(),
          }),
        ),
      ).toBe('許可');

      // オーナーが閲覧者へ降格すると、使った招待も同時に失効する
      const res = await updateMemberRole(owner.db, targetSid, guest.uid, 'viewer');
      expect(res.revokedInviteIds).toEqual([editInv.token]);
      const invSnap = await getDoc(inviteDocRef(owner.db, targetSid, editInv.token));
      expect(invSnap.data()?.revokedAt).not.toBeNull();
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBe('viewer');
      expect(
        await attempt(() =>
          updateDoc(partDocRef(guest.db, targetSid, 'part-0'), {
            name: '降格後編集',
            rev: increment(1),
            updatedBy: guest.uid,
            updatedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');

      // 元の招待リンクでの再参加も、members への直接書き込みも拒否される
      expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, editInv.token, 'editor'))).toBe('拒否');
      expect(
        await attempt(() =>
          setDoc(memberDocRef(guest.db, targetSid, guest.uid), {
            uid: guest.uid,
            role: 'editor',
            inviteId: editInv.token,
            joinedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBe('viewer');
      expect(
        await attempt(() =>
          updateDoc(partDocRef(guest.db, targetSid, 'part-0'), {
            name: '再参加後編集',
            rev: increment(1),
            updatedBy: guest.uid,
            updatedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');
    } finally {
      await guest.dispose();
    }
  });

  it('#72: 複数招待を経てから降格した場合も、それまで使った招待がすべて失効する', async () => {
    const targetSid = await createSpace(owner.db, owner.authState(), '#72複数招待スペース', makeEmuBoard(1, 0));
    const guest = await createEmuClient('demoted-multi-72', { user: 'rules-demoted-multi-72' });
    try {
      const e1 = await createInvite(owner.db, owner.uid, targetSid, 'editor');
      const v1 = await createInvite(owner.db, owner.uid, targetSid, 'viewer');
      const e2 = await createInvite(owner.db, owner.uid, targetSid, 'editor');

      await joinWithInvite(guest.db, guest.uid, targetSid, e1.token, 'editor');
      await joinWithInvite(guest.db, guest.uid, targetSid, v1.token, 'viewer');
      await joinWithInvite(guest.db, guest.uid, targetSid, e2.token, 'editor');

      const res = await updateMemberRole(owner.db, targetSid, guest.uid, 'viewer');
      expect(new Set(res.revokedInviteIds)).toEqual(new Set([e1.token, v1.token, e2.token]));

      for (const inv of [e1, v1, e2]) {
        const snap = await getDoc(inviteDocRef(owner.db, targetSid, inv.token));
        expect(snap.data()?.revokedAt).not.toBeNull();
        expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, inv.token, inv.role))).toBe('拒否');
      }
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBe('viewer');
    } finally {
      await guest.dispose();
    }
  });

  it('#72: 閲覧者から編集者へ上げる場合は招待を失効せず、その後の降格で失効する', async () => {
    const targetSid = await createSpace(owner.db, owner.authState(), '#72昇格スペース', makeEmuBoard(1, 0));
    const guest = await createEmuClient('promoted-72', { user: 'rules-promoted-72' });
    const other = await createEmuClient('other-72', { user: 'rules-other-72' });
    try {
      const viewInv = await createInvite(owner.db, owner.uid, targetSid, 'viewer');
      await joinWithInvite(guest.db, guest.uid, targetSid, viewInv.token, 'viewer');

      // 昇格では招待を失効しない
      const promoteRes = await updateMemberRole(owner.db, targetSid, guest.uid, 'editor');
      expect(promoteRes.revokedInviteIds).toEqual([]);
      expect((await getDoc(inviteDocRef(owner.db, targetSid, viewInv.token))).data()?.revokedAt).toBeNull();
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBe('editor');
      expect(await attempt(() => joinWithInvite(other.db, other.uid, targetSid, viewInv.token, 'viewer'))).toBe('許可');

      // その後降格すると使用済み招待が失効する
      const demoteRes = await updateMemberRole(owner.db, targetSid, guest.uid, 'viewer');
      expect(demoteRes.revokedInviteIds).toEqual([viewInv.token]);
      expect((await getDoc(inviteDocRef(owner.db, targetSid, viewInv.token))).data()?.revokedAt).not.toBeNull();
      expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, viewInv.token, 'viewer'))).toBe('拒否');
      expect(await attempt(() => joinWithInvite(other.db, other.uid, targetSid, viewInv.token, 'viewer'))).toBe('拒否');
    } finally {
      await guest.dispose();
      await other.dispose();
    }
  });

  it('#73: 招待Aで参加後に招待Bで入り直した参加者を削除すると、A・B ともに失効して戻れない', async () => {
    const targetSid = await createSpace(owner.db, owner.authState(), '#73検証スペース', makeEmuBoard(1, 0));
    const guest = await createEmuClient('removed-multi-73', { user: 'rules-removed-multi-73' });
    try {
      const invA = await createInvite(owner.db, owner.uid, targetSid, 'editor');
      const invB = await createInvite(owner.db, owner.uid, targetSid, 'viewer');
      await joinWithInvite(guest.db, guest.uid, targetSid, invA.token, 'editor');
      await joinWithInvite(guest.db, guest.uid, targetSid, invB.token, 'viewer');

      const members = await listMembers(owner.db, targetSid);
      const listed = members.find((m) => m.uid === guest.uid);
      expect(listed?.inviteId).toBe(invB.token);
      expect(new Set(listed?.inviteIds)).toEqual(new Set([invA.token, invB.token]));

      const res = await removeMember(owner.db, targetSid, guest.uid);
      expect(new Set(res.revokedInviteIds)).toEqual(new Set([invA.token, invB.token]));
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBeNull();

      expect((await getDoc(inviteDocRef(owner.db, targetSid, invA.token))).data()?.revokedAt).not.toBeNull();
      expect((await getDoc(inviteDocRef(owner.db, targetSid, invB.token))).data()?.revokedAt).not.toBeNull();
      expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, invA.token, 'editor'))).toBe('拒否');
      expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, invB.token, 'viewer'))).toBe('拒否');
    } finally {
      await guest.dispose();
    }
  });

  it('#73: 一度退出して別の招待で再参加した後に削除しても、過去の招待を含めすべて失効する', async () => {
    const targetSid = await createSpace(owner.db, owner.authState(), '#73退出再参加スペース', makeEmuBoard(1, 0));
    const guest = await createEmuClient('removed-leave-73', { user: 'rules-removed-leave-73' });
    try {
      const invA = await createInvite(owner.db, owner.uid, targetSid, 'editor');
      const invB = await createInvite(owner.db, owner.uid, targetSid, 'viewer');
      await joinWithInvite(guest.db, guest.uid, targetSid, invA.token, 'editor');
      await leaveSpace(guest.db, guest.uid, targetSid);
      await joinWithInvite(guest.db, guest.uid, targetSid, invB.token, 'viewer');

      const res = await removeMember(owner.db, targetSid, guest.uid);
      expect(new Set(res.revokedInviteIds)).toEqual(new Set([invA.token, invB.token]));
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBeNull();
      expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, invA.token, 'editor'))).toBe('拒否');
      expect(await attempt(() => joinWithInvite(guest.db, guest.uid, targetSid, invB.token, 'viewer'))).toBe('拒否');
    } finally {
      await guest.dispose();
    }
  });

  it('inviteUsages のルール保護（未記録参加・本人読取/削除・偽造の拒否）とスペース削除時の一括削除', async () => {
    const tempOwner = await createEmuClient('usage-owner', { user: 'rules-usage-owner' });
    const guest = await createEmuClient('usage-guest', { user: 'rules-usage-guest' });
    try {
      const targetSid = await createSpace(tempOwner.db, tempOwner.authState(), '使用履歴ルール検証', makeEmuBoard(1, 0));
      const inv = await createInvite(tempOwner.db, tempOwner.uid, targetSid, 'editor');

      // inviteUsages を同時書き込みせず members だけ作ろうとすると拒否される
      expect(
        await attempt(() =>
          setDoc(memberDocRef(guest.db, targetSid, guest.uid), {
            uid: guest.uid,
            role: 'editor',
            inviteId: inv.token,
            joinedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');

      // 他人名義や不正 ID での inviteUsages 書き込みは拒否される
      expect(
        await attempt(() =>
          setDoc(inviteUsageDocRef(guest.db, targetSid, editor.uid, inv.token), {
            uid: editor.uid,
            inviteId: inv.token,
            usedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');
      expect(
        await attempt(() =>
          setDoc(inviteUsageDocRef(guest.db, targetSid, guest.uid, randomToken()), {
            uid: guest.uid,
            inviteId: inv.token,
            usedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');

      // 正規のバッチ参加は許可され、本人の inviteUsages 読取・一覧・削除は拒否される
      await joinWithInvite(guest.db, guest.uid, targetSid, inv.token, 'editor');
      expect(await attempt(() => getDoc(inviteUsageDocRef(guest.db, targetSid, guest.uid, inv.token)))).toBe('拒否');
      expect(await attempt(() => getDocs(collection(guest.db, 'spaces', targetSid, 'inviteUsages')))).toBe('拒否');
      expect(await attempt(() => deleteDoc(inviteUsageDocRef(guest.db, targetSid, guest.uid, inv.token)))).toBe('拒否');

      // 既存の inviteUsages の inviteId 書き換えは拒否される
      const inv2 = await createInvite(tempOwner.db, tempOwner.uid, targetSid, 'viewer');
      expect(
        await attempt(() =>
          updateDoc(inviteUsageDocRef(guest.db, targetSid, guest.uid, inv.token), {
            inviteId: inv2.token,
            usedAt: serverTimestamp(),
          }),
        ),
      ).toBe('拒否');

      // スペース削除時に inviteUsages も削除される
      expect((await getDocs(collection(tempOwner.db, 'spaces', targetSid, 'inviteUsages'))).size).toBe(1);
      await deleteSpace(tempOwner.db, tempOwner.uid, targetSid);
      expect((await getDocs(collection(tempOwner.db, 'spaces', targetSid, 'inviteUsages'))).size).toBe(0);
    } finally {
      await tempOwner.dispose();
      await guest.dispose();
    }
  });

  it('招待の読み取り・失効に失敗した場合はエラーを握りつぶさず中止し、参加状態や招待が中途半端に変わらない', async () => {
    const offlineOwner = await createEmuClient('offline-owner', { user: 'rules-offline-owner' });
    const guest = await createEmuClient('offline-guest', { user: 'rules-offline-guest' });
    try {
      const targetSid = await createSpace(offlineOwner.db, offlineOwner.authState(), '失効失敗検証', makeEmuBoard(1, 0));
      const inv = await createInvite(offlineOwner.db, offlineOwner.uid, targetSid, 'editor');
      await joinWithInvite(guest.db, guest.uid, targetSid, inv.token, 'editor');

      // 非オーナーによる操作（permission-denied）は InviteRevocationError（code 付き）で失敗する
      await expect(removeMember(guest.db, targetSid, guest.uid)).rejects.toSatisfy(
        (err: unknown) => err instanceof InviteRevocationError && err.code === 'permission-denied',
      );
      await expect(updateMemberRole(guest.db, targetSid, guest.uid, 'viewer')).rejects.toSatisfy(
        (err: unknown) => err instanceof InviteRevocationError && err.code === 'permission-denied',
      );

      // オーナーがオフライン時は読み取り・失効に失敗し、エラーを握りつぶさず InviteRevocationError を投げる
      await disableNetwork(offlineOwner.db);
      try {
        await expect(removeMember(offlineOwner.db, targetSid, guest.uid)).rejects.toBeInstanceOf(InviteRevocationError);
        await expect(updateMemberRole(offlineOwner.db, targetSid, guest.uid, 'viewer')).rejects.toBeInstanceOf(
          InviteRevocationError,
        );
      } finally {
        await enableNetwork(offlineOwner.db);
      }

      // 失敗後はメンバーも招待もそのまま残っている
      expect(await fetchRole(guest.db, guest.uid, targetSid)).toBe('editor');
      expect((await getDoc(inviteDocRef(offlineOwner.db, targetSid, inv.token))).data()?.revokedAt).toBeNull();
    } finally {
      await offlineOwner.dispose();
      await guest.dispose();
    }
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

describe('新規スペース作成の認証要件', () => {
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

  it('Google はスペースを作成でき、匿名・未ログイン・未確認メールは拒否される', async () => {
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
      '新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。',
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
