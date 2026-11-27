// disableNetwork → オフラインで書く → enableNetwork の後、購読がサーバーの内容に戻るかを数える。
// 試作の層は使わず、SDK の呼び出しだけで確かめる。ルールの影響を除くため、持ち主1人で読み書きする。
import {
  collection, disableNetwork, doc, enableNetwork, onSnapshot, serverTimestamp, updateDoc, increment,
} from 'firebase/firestore';
import { clearEmulatorData, createClient } from '../src/emulator.ts';
import { makeBoard } from '../src/generate.ts';
import { PER_PART, memosRef, partRef, seed, spaceRef } from '../src/layouts.ts';
import { orderedParts } from '../src/model.ts';
import { randomToken } from '../src/sharing.ts';
import { environment, save, sleep } from './util.ts';

const TRIALS = 20;
const WAIT_MS = 5000;
await clearEmulatorData();
// 戻らなかった場合に、別のクライアントの変更が届くかを調べるための書き手。
const writer = await createClient('writer', { user: 'owner' });
const rows: object[] = [];

for (const kind of ['文書の購読だけ', 'クエリの購読だけ', '文書2つ＋クエリ（パーツ単位方式と同じ）']) {
  let stuck = 0;
  let writeUnacked = 0;
  let stuckStillReceives = 0;
  // 戻らなかった場合に、順に試す回避策で回復した回数。
  const recovery = { resubscribe: 0, toggleNetwork: 0, newClient: 0 };
  for (let trial = 0; trial < TRIALS; trial++) {
    // 前の試行の影響を除くため、毎回新しいクライアントを使う。
    const client = await createClient('reconnect', { user: 'owner' });
    const sid = randomToken();
    const board = makeBoard(6, 2);
    await seed(client, sid, board, PER_PART);
    const id = orderedParts(board)[0]!.id;
    const latest = new Map<string, { fromCache: boolean; hasPendingWrites: boolean }>();
    const seen = new Set<string>();
    const listen = (key: string, target: any) =>
      onSnapshot(target, { includeMetadataChanges: true }, (snap: any) => {
        latest.set(key, snap.metadata);
        for (const d of snap.docs ?? [snap]) seen.add(String(d.data()?.name));
      });
    const subscribeAll = () => [
      ...(kind !== 'クエリの購読だけ' ? [listen('space', spaceRef(client, sid))] : []),
      ...(kind !== '文書の購読だけ' ? [listen('parts', collection(client.db, 'spaces', sid, 'parts'))] : []),
      ...(kind.startsWith('文書2つ') ? [listen('memos', memosRef(client, sid))] : []),
    ];
    let unsubscribes = subscribeAll();
    const settled = () => latest.size === unsubscribes.length && [...latest.values()].every((m) => !m.fromCache && !m.hasPendingWrites);
    const until = async () => {
      const deadline = Date.now() + WAIT_MS;
      while (!settled() && Date.now() < deadline) await sleep(20);
      return settled();
    };
    if (!(await until())) throw new Error('initial load failed');

    await disableNetwork(client.db);
    const write = kind === '文書の購読だけ'
      ? updateDoc(doc(client.db, 'spaces', sid), { name: 'offline', updatedAt: serverTimestamp() })
      : updateDoc(partRef(client, sid, id), { name: 'offline', rev: increment(1), updatedBy: client.uid, updatedAt: serverTimestamp() });
    let acked = false;
    write.then(() => (acked = true), () => undefined);
    await sleep(100);
    await enableNetwork(client.db);
    if (!(await until())) {
      stuck += 1;
      const target = kind === '文書の購読だけ' ? spaceRef(writer, sid) : partRef(writer, sid, orderedParts(board)[1]!.id);
      await updateDoc(target, kind === '文書の購読だけ'
        ? { name: 'from-other', updatedAt: serverTimestamp() }
        : { name: 'from-other', rev: increment(1), updatedBy: writer.uid, updatedAt: serverTimestamp() });
      await sleep(3000);
      if (seen.has('from-other')) stuckStillReceives += 1;

      for (const u of unsubscribes) u();
      latest.clear();
      unsubscribes = subscribeAll();
      if (await until()) recovery.resubscribe += 1;
      else {
        await disableNetwork(client.db);
        await enableNetwork(client.db);
        if (await until()) recovery.toggleNetwork += 1;
        else {
          const fresh = await createClient('fresh', { user: 'owner' });
          let ok = false;
          const stop = onSnapshot(collection(fresh.db, 'spaces', sid, 'parts'), { includeMetadataChanges: true }, (snap) => (ok ||= !snap.metadata.fromCache));
          await sleep(3000);
          if (ok) recovery.newClient += 1;
          stop();
          await fresh.dispose();
        }
      }
    }
    if (!acked) writeUnacked += 1;
    for (const u of unsubscribes) u();
    await Promise.race([client.dispose(), sleep(3000)]);
  }
  rows.push({ listeners: kind, trials: TRIALS, stuck, stuckStillReceives, recovery, writeUnacked, waitMs: WAIT_MS });
  console.log(JSON.stringify(rows.at(-1)));
}
save('reconnect-probe', { environment: environment(), rows });
process.exit(0);
