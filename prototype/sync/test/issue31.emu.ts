// #31 の7項目のうち、ほかのテストで扱わない項目（3、4、6）。
//   1 → rules.emu.ts、2 と 7 → guest.emu.ts、5 → layouts.emu.ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clearEmulatorData, createClient, type Client } from '../src/emulator.ts';
import { makeBoard } from '../src/generate.ts';
import { GuestStore, MemoryStore } from '../src/guest/localStore.ts';
import { PER_PART, open, seed, waitFor } from '../src/layouts.ts';
import { canonicalState, orderedParts } from '../src/model.ts';
import { SpaceSession } from '../src/session.ts';
import { createInvite, join, leave, listMySpaces, randomToken } from '../src/sharing.ts';

let alice: Client;
let bob: Client;

beforeAll(async () => {
  await clearEmulatorData();
  alice = await createClient('alice', { user: 'i31-alice' });
  bob = await createClient('bob', { user: 'i31-bob' });
});
afterAll(async () => {
  await alice.dispose();
  await bob.dispose();
});

async function contents(client: Client, sid: string) {
  const handle = open(client, sid, PER_PART);
  await handle.ready;
  const result = canonicalState(handle.state());
  handle.close();
  return result;
}

describe('#31-3 接続中にスペースを切り替えても、別のスペースは置き換わらない', () => {
  it('購読と書き込みは、開いたスペース ID に固定される', async () => {
    const shared = randomToken();
    const other = randomToken();
    await seed(alice, shared, makeBoard(6, 2, '共有'), PER_PART);
    await seed(bob, other, makeBoard(4, 1, '自分用'), PER_PART);
    await join(bob, await createInvite(alice, shared, 'editor'));
    const sharedSession = await SpaceSession.open(bob, shared);
    const otherBefore = await contents(bob, other);

    // 画面を「自分用」に切り替えて編集する。共有の購読は開いたままにする。
    const otherSession = await SpaceSession.open(bob, other);
    const aliceSession = await SpaceSession.open(alice, shared);
    const target = orderedParts(aliceSession.handle.state())[0]!.id;
    await aliceSession.dispatch({ type: 'editPart', id: target, edits: [{ path: ['name'], value: '受信中の変更' }] }).done;
    await waitFor(sharedSession.handle, () => sharedSession.handle.state().parts.get(target)!.name === '受信中の変更');
    // 受信しても、表示中の「自分用」は変わらない。
    expect(canonicalState(otherSession.handle.state())).toBe(otherBefore);

    const sharedBefore = await contents(alice, shared);
    await otherSession.dispatch({ type: 'bulkDelete', ids: orderedParts(otherSession.handle.state()).map((p) => p.id).slice(0, 2) }).done;
    // 「自分用」の編集は、共有に届かない。
    expect(await contents(alice, shared)).toBe(sharedBefore);
    for (const s of [sharedSession, otherSession, aliceSession]) s.close();
  });
});

describe('#31-4 同名のスペースに参加・退出しても、自分のスペースは変わらない', () => {
  it('参加は参加情報を1件作るだけで、退出はそれを消すだけ', async () => {
    const mine = randomToken();
    const theirs = randomToken();
    await seed(bob, mine, makeBoard(3, 1, 'スペース1'), PER_PART);
    await seed(alice, theirs, makeBoard(8, 2, 'スペース1'), PER_PART);
    const guest = new GuestStore(new MemoryStore());
    await guest.load();
    await guest.saveAll({ id: randomToken(), ...makeBoard(2, 0, 'スペース1') });
    const mineBefore = await contents(bob, mine);
    const theirsBefore = await contents(alice, theirs);
    const guestBefore = canonicalState((await guest.load()).spaces[0]!);

    await join(bob, await createInvite(alice, theirs, 'editor'));
    const joined = (await listMySpaces(bob)).filter((s) => s.name === 'スペース1');
    expect(joined.map((s) => s.id)).toEqual(expect.arrayContaining([mine, theirs]));
    (await SpaceSession.open(bob, theirs)).close();
    await leave(bob, theirs);

    expect(await contents(bob, mine)).toBe(mineBefore);
    expect(await contents(alice, theirs)).toBe(theirsBefore);
    expect(canonicalState((await guest.load()).spaces[0]!)).toBe(guestBefore);
    expect((await listMySpaces(bob)).map((s) => s.id)).not.toContain(theirs);
    await expect(SpaceSession.open(bob, theirs)).rejects.toThrow('no access');
  });
});

describe('#31-6 スペース名を変えても、チャンネルメモは残る', () => {
  it('メモはスペース ID の下にあり、改名は名前の項目だけを変える', async () => {
    const sid = randomToken();
    await seed(alice, sid, makeBoard(5, 3, '旧名'), PER_PART);
    const session = await SpaceSession.open(alice, sid);
    const memos = { ...session.handle.state().memos };
    const result = session.dispatch({ type: 'renameSpace', name: '新名' });
    expect(result.stats.docWrites).toBe(1);
    await result.done;
    session.close();
    const handle = open(alice, sid, PER_PART);
    await handle.ready;
    expect(handle.state().name).toBe('新名');
    expect(handle.state().memos).toEqual(memos);
    handle.close();
  });
});
