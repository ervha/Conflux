// エミュレータの購読の挙動を調べる: パーツ1件の更新で、購読側に何件の文書が送られるか。
// 書く側は購読しないので、記録される受信はすべて購読側のもの。
import { FieldPath, increment, serverTimestamp, setLogLevel, updateDoc } from 'firebase/firestore';
import { clearEmulatorData, createClient } from '../src/emulator.ts';
import { makeBoard } from '../src/generate.ts';
import { PER_PART, open, partRef, seed, waitFor } from '../src/layouts.ts';
import { orderedParts } from '../src/model.ts';
import { startProxy } from '../src/netProxy.ts';
import { randomToken } from '../src/sharing.ts';
import { environment, save, sleep } from './util.ts';

await clearEmulatorData();
const writer = await createClient('writer', { user: 'owner' });
const rows: object[] = [];
for (const n of [10, 100, 300]) {
  const proxy = await startProxy(0);
  const observer = await createClient('observer', { user: 'owner', firestorePort: proxy.port });
  const sid = randomToken();
  const board = makeBoard(n);
  await seed(writer, sid, board, PER_PART);
  const handle = open(observer, sid, PER_PART);
  await handle.ready;
  await sleep(500);

  const lines: string[] = [];
  const methods = ['log', 'error', 'info', 'debug', 'warn'] as const;
  const originals = methods.map((m) => console[m]);
  for (const m of methods) console[m] = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
  const delivered = handle.delivered();
  const down = proxy.down();
  setLogLevel('debug');
  const id = orderedParts(board)[0]!.id;
  await updateDoc(partRef(writer, sid, id), new FieldPath('name'), 'probe', 'rev', increment(1),
    'updatedBy', writer.uid, 'updatedAt', serverTimestamp());
  await waitFor(handle, () => handle.state().parts.get(id)?.name === 'probe');
  await sleep(500);
  setLogLevel('silent');
  methods.forEach((m, i) => (console[m] = originals[i]!));

  const listen = lines.filter((l) => l.includes("'Listen'") && l.includes('received'));
  const row = {
    parts: n,
    sdkChangedDocs: handle.delivered() - delivered,
    wireDocumentMessages: listen.filter((l) => l.includes('documentChange:')).length,
    resetMessages: listen.filter((l) => l.includes("targetChangeType: 'RESET'")).length,
    receivedKB: Math.round((proxy.down() - down) / 102.4) / 10,
  };
  rows.push(row);
  console.log(JSON.stringify(row));
  handle.close();
  await observer.dispose();
  await proxy.close();
}
save('watch-probe', { environment: environment(), rows });
await writer.dispose();
process.exit(0);
