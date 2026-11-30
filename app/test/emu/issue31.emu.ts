// #31 の7項目のうち、スペース切り替え・同名スペース・改名後のメモ/チェック維持（#31-3・#31-4・#31-6）。
import { increment, serverTimestamp, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  GuestStore,
  MemoryStore,
  SpaceSession,
  canonicalContent,
  createInvite,
  createSpace,
  deleteSpace,
  joinWithInvite,
  leaveSpace,
  listMySpaces,
  openFirestoreSpace,
  orderedParts,
  spaceDocRef,
} from '@/data';
import { clearEmulatorData, createEmuClient, makeEmuBoard, type EmuClient } from './emulator';

let alice: EmuClient;
let bob: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  alice = await createEmuClient('i31-alice', { user: 'i31-alice' });
  bob = await createEmuClient('i31-bob', { user: 'i31-bob' });
});

afterAll(async () => {
  await alice.dispose();
  await bob.dispose();
});

async function readCloudContent(client: EmuClient, sid: string): Promise<string> {
  const handle = openFirestoreSpace(client.db, client.uid, sid);
  await handle.ready;
  const content = canonicalContent(handle.state());
  handle.close();
  return content;
}

describe('#31-3 スペースを切り替えても別のスペースが置き換わらない', () => {
  it('購読と書き込み先がセッションごとの spaceId に固定される', async () => {
    const shared = await createSpace(alice.db, alice.authState(), '共有スペース', makeEmuBoard(5, 2));
    const mine = await createSpace(bob.db, bob.authState(), '自分用スペース', makeEmuBoard(3, 1));
    await joinWithInvite(bob.db, bob.uid, shared, (await createInvite(alice.db, alice.uid, shared, 'editor')).token, 'editor');

    const bobShared = await SpaceSession.open(openFirestoreSpace(bob.db, bob.uid, shared), { queuePolicy: { delayMs: 0 } });
    const mineBefore = await readCloudContent(bob, mine);

    const bobMine = await SpaceSession.open(openFirestoreSpace(bob.db, bob.uid, mine), { queuePolicy: { delayMs: 0 } });
    const aliceShared = await SpaceSession.open(openFirestoreSpace(alice.db, alice.uid, shared), {
      queuePolicy: { delayMs: 0 },
    });

    const targetId = orderedParts(aliceShared.view())[0]!.id;
    await aliceShared.dispatch({ type: 'editPart', id: targetId, edits: [{ path: ['name'], value: '受信した更新' }] }).done;
    await expect.poll(() => bobShared.view().parts.get(targetId)?.name, { timeout: 10_000 }).toBe('受信した更新');
    expect(canonicalContent(bobMine.view())).toBe(mineBefore);

    const sharedBefore = await readCloudContent(alice, shared);
    await bobMine.dispatch({ type: 'deletePart', id: orderedParts(bobMine.view())[0]!.id }).done;
    expect(await readCloudContent(alice, shared)).toBe(sharedBefore);

    bobShared.close();
    bobMine.close();
    aliceShared.close();
  });
});

describe('#31-4 同名のスペースに参加・退出しても自分のスペースやゲストデータが変わらない', () => {
  it('参加は members の追加、退出はその削除だけ', async () => {
    const mine = await createSpace(bob.db, bob.authState(), 'スペース1', makeEmuBoard(3, 1));
    const theirs = await createSpace(alice.db, alice.authState(), 'スペース1', makeEmuBoard(7, 2));

    const guestStore = new GuestStore(new MemoryStore());
    await guestStore.load();
    const guestBoard = makeEmuBoard(2, 0, 'guest-same');
    await guestStore.saveAll({
      id: 'guest-same',
      name: 'スペース1',
      parts: new Map(guestBoard.parts.map((p) => [p.id, p])),
      memos: guestBoard.memos,
      trash: [],
      checks: {},
    });

    const mineBefore = await readCloudContent(bob, mine);
    const theirsBefore = await readCloudContent(alice, theirs);

    await joinWithInvite(bob.db, bob.uid, theirs, (await createInvite(alice.db, alice.uid, theirs, 'editor')).token, 'editor');
    const sameNamed = (await listMySpaces(bob.db, bob.uid)).filter((s) => s.name === 'スペース1');
    expect(sameNamed.map((s) => s.id)).toEqual(expect.arrayContaining([mine, theirs]));

    await leaveSpace(bob.db, bob.uid, theirs);
    expect(await readCloudContent(bob, mine)).toBe(mineBefore);
    expect(await readCloudContent(alice, theirs)).toBe(theirsBefore);
    expect((await listMySpaces(bob.db, bob.uid)).map((s) => s.id)).not.toContain(theirs);
    expect((await guestStore.load()).spaces[0]!.parts.size).toBe(2);
  });
});

it('参加先のスペースを取得できないときは一覧取得を失敗として返す', async () => {
  const sid = await createSpace(alice.db, alice.authState(), '取得できない参加先');
  const invite = await createInvite(alice.db, alice.uid, sid, 'viewer');
  await joinWithInvite(bob.db, bob.uid, sid, invite.token, 'viewer');

  // 参加情報が残ったまま、親文書が読めなくなった状態を作る。
  await updateDoc(spaceDocRef(alice.db, sid), {
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: alice.uid,
    rev: increment(1),
  });
  try {
    await expect(listMySpaces(bob.db, bob.uid)).rejects.toMatchObject({ code: 'permission-denied' });
  } finally {
    await leaveSpace(bob.db, bob.uid, sid);
  }
});

describe('#31-5・#31-6 スペース改名でメモが保たれ、スペース削除も全体に反映される', () => {
  it('改名してもチャンネルメモが残り、スペース削除は開いている相手に通知される', async () => {
    const sid = await createSpace(alice.db, alice.authState(), '旧名', makeEmuBoard(4, 3));
    await joinWithInvite(bob.db, bob.uid, sid, (await createInvite(alice.db, alice.uid, sid, 'viewer')).token, 'viewer');

    const aliceSession = await SpaceSession.open(openFirestoreSpace(alice.db, alice.uid, sid), {
      queuePolicy: { delayMs: 0 },
    });
    const bobSession = await SpaceSession.open(openFirestoreSpace(bob.db, bob.uid, sid));
    const memosBefore = { ...aliceSession.view().memos };

    await aliceSession.dispatch({ type: 'renameSpace', name: '新名' }).done;
    await expect.poll(() => bobSession.view().name, { timeout: 10_000 }).toBe('新名');
    expect(bobSession.view().memos).toEqual(memosBefore);

    aliceSession.close();
    await deleteSpace(alice.db, alice.uid, sid);
    await expect.poll(() => bobSession.saveStatus(), { timeout: 10_000 }).toBe('error');
    bobSession.close();
  });
});
