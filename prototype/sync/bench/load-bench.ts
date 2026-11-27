// 初回表示の読み込み: 文書数、時間、受信バイト数。文書サイズの上限とバッチの上限も調べる。
import { writeBatch, serverTimestamp, setDoc } from 'firebase/firestore';
import { clearEmulatorData, createClient } from '../src/emulator.ts';
import { makeBoard, makePart } from '../src/generate.ts';
import { blobData, encodePart, newPartMeta, open, partRef, seed, spaceRef, blobRef } from '../src/layouts.ts';
import { startProxy } from '../src/netProxy.ts';
import { createInvite, join, randomToken } from '../src/sharing.ts';
import { documentSize, leafCount } from '../src/size.ts';
import { MEASURED } from './layouts.ts';
import { environment, quantile, round, save, sleep } from './util.ts';

const SIZES = [50, 100, 300];
const RTTS = [0, 100];
const TRIALS = 10;

await clearEmulatorData();
const writer = await createClient('writer', { user: 'owner' });
const env = environment();
const rows: object[] = [];
const sizes: object[] = [];
const spaces = new Map<string, string>();

for (const n of SIZES) {
  const board = makeBoard(n);
  for (const { id, strategy } of MEASURED) {
    const sid = randomToken();
    spaces.set(`${n}/${id}`, sid);
    await seed(writer, sid, board, strategy);
  }
  const array = blobData(board, 'array');
  const map = blobData(board, 'map');
  const partDocs = [...board.parts.values()].map((p) =>
    documentSize(`spaces/${'s'.repeat(48)}/parts/${p.id}`, { ...encodePart(p, 'map'), rev: 1, updatedBy: 'u'.repeat(28), updatedAt: new Date() }));
  sizes.push({
    parts: n,
    arrayDocBytes: documentSize(`spaces/${'s'.repeat(48)}/blob/array`, { ...array, updatedAt: new Date() }),
    mapDocBytes: documentSize(`spaces/${'s'.repeat(48)}/blob/map`, { ...map, updatedAt: new Date() }),
    mapLeafFields: leafCount(map.parts),
    partDocBytesMedian: quantile(partDocs, 0.5),
    partDocBytesMax: Math.max(...partDocs),
    partDocsTotalBytes: partDocs.reduce((a, b) => a + b, 0),
  });
}

for (const rtt of RTTS) {
  for (const n of SIZES) {
    for (const { id, strategy } of MEASURED) {
      const proxy = await startProxy(rtt);
      const times: number[] = [];
      const bytes: number[] = [];
      let docs = 0;
      // 最初の1回は、JIT とエミュレータの準備を含むので捨てる。
      for (let trial = 0; trial <= TRIALS; trial++) {
        const reader = await createClient('reader', { user: 'owner', firestorePort: proxy.port });
        const before = proxy.down();
        const handle = open(reader, spaces.get(`${n}/${id}`)!, strategy);
        const result = await handle.ready;
        if (handle.state().parts.size !== n) throw new Error(`loaded ${handle.state().parts.size} of ${n}`);
        await sleep(50);
        if (trial > 0) {
          times.push(result.ms);
          bytes.push(proxy.down() - before);
        }
        docs = result.docs;
        handle.close();
        await reader.dispose();
      }
      await proxy.close();
      const row = {
        rttMs: rtt, parts: n, layout: id, docs,
        medianMs: round(quantile(times, 0.5)), p95Ms: round(quantile(times, 0.95)),
        minMs: round(Math.min(...times)), maxMs: round(Math.max(...times)),
        receivedKB: round(quantile(bytes, 0.5) / 1024),
        samplesMs: times.map((t) => round(t)),
      };
      rows.push(row);
      console.log(JSON.stringify({ ...row, samplesMs: undefined }));
    }
  }
}

// 1文書方式で保存できる最大のパーツ数（エミュレータが拒否する点を二分探索）。
const limits: object[] = [];
for (const layout of ['array', 'map'] as const) {
  let low = 300;
  let high = 4000;
  let message = '';
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    const sid = randomToken();
    await setDoc(spaceRef(writer, sid), { name: 'limit', ownerUid: writer.uid, importState: 'ready', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    try {
      await setDoc(blobRef(writer, sid, layout), blobData(makeBoard(mid, 0), layout));
      low = mid;
    } catch (error) {
      high = mid;
      message = String((error as Error).message).slice(0, 200);
    }
  }
  const estimate = documentSize(`spaces/${'s'.repeat(48)}/blob/${layout}`, { ...blobData(makeBoard(low, 0), layout), updatedAt: new Date() });
  limits.push({ layout, maxParts: low, estimatedBytesAtMax: estimate, rejectedWith: message });
  console.log(JSON.stringify(limits.at(-1)));
}

// 1回のバッチに入れられる件数。本番の上限と違う可能性があるので、エミュレータの結果として記録する。
const editor = await createClient('editor', { user: 'editor' });
const batches: object[] = [];
for (const who of [writer, editor]) {
  for (const count of [20, 300, 500, 501, 1000]) {
    const sid = randomToken();
    await seed(writer, sid, makeBoard(0, 0), MEASURED[2]!.strategy);
    await join(editor, await createInvite(writer, sid, 'editor'));
    const batch = writeBatch(who.db);
    for (let i = 0; i < count; i++) {
      const part = makePart(i);
      batch.set(partRef(who, sid, part.id), { ...encodePart(part, 'map'), ...newPartMeta(who) });
    }
    let result = 'ok';
    const started = performance.now();
    try {
      await batch.commit();
    } catch (error) {
      result = String((error as Error).message).slice(0, 160);
    }
    batches.push({ role: who === writer ? 'owner' : 'editor', count, result, ms: round(performance.now() - started) });
    console.log(JSON.stringify(batches.at(-1)));
  }
}

save('load', { environment: env, trials: TRIALS, sizes, rows, limits, batches });
await editor.dispose();
await writer.dispose();
process.exit(0);
