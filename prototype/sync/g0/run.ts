// G0: 購読中に A の接続を切り、戻した後に B の変更が A に届くかを繰り返し確かめる。
// 手順は docs/react-migration-evaluation.md 7.3 と、試作B の bench/reconnect-probe.ts に合わせている。
//
//   npm run g0:build
//   node g0/run.ts --target emulator --trials 20        # エミュレータ（別に起動しておく）
//   node g0/run.ts --target staging --trials 20         # 検証用プロジェクト conflux-test-23667
//
// 結果は g0/results/<label>.json に書く。
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launchChrome, type Browser, type Page } from './chrome.ts';
import { startCutProxy, type CutProxy } from './cutProxy.ts';

const MODES = ['sdk', 'devtools', 'proxy-reset', 'proxy-blackhole'] as const;
type Mode = (typeof MODES)[number];
const RECOVERIES = ['resubscribe', 'toggle', 'recreate'] as const;
type Recovery = (typeof RECOVERIES)[number];

const { values: args } = parseArgs({
  options: {
    target: { type: 'string', default: 'emulator' },
    modes: { type: 'string', default: MODES.join(',') },
    cache: { type: 'string', default: 'memory' },
    cut: { type: 'string', default: '5000' },
    trials: { type: 'string', default: '20' },
    recovery: { type: 'string', default: RECOVERIES.join(',') },
    // 7.3 の「15 秒以内に届かなければ停止」
    'deliver-ms': { type: 'string', default: '15000' },
    // 停止の検知の案（7.4）: 復帰から この時間たっても、購読がサーバーの内容に戻らない
    'detect-ms': { type: 'string', default: '5000' },
    // 回復手段を使ってから届くまで待つ時間（既定は --deliver-ms と同じ）
    'recovery-wait-ms': { type: 'string' },
    label: { type: 'string' },
    // 後片付けをしない（スペースの下の文書と匿名アカウントを残す）
    keep: { type: 'boolean', default: false },
  },
});

const target = args.target as 'emulator' | 'staging';
if (target !== 'emulator' && target !== 'staging') throw new Error('--target は emulator か staging');
const modes = args.modes.split(',') as Mode[];
for (const m of modes) if (!MODES.includes(m)) throw new Error(`不明な切り方: ${m}`);
const caches = args.cache.split(',') as ('memory' | 'persistent')[];
const cuts = args.cut.split(',').map(Number);
const trials = Number(args.trials);
// none: 回復手段を使わず、自然に届くまでの時間を測る（--deliver-ms を長くして使う）
const recoveries = (args.recovery === 'none' ? [] : args.recovery.split(',')) as Recovery[];
for (const r of recoveries) if (!RECOVERIES.includes(r)) throw new Error(`不明な回復手段: ${r}`);
const DELIVER_MS = Number(args['deliver-ms']);
const DETECT_MS = Number(args['detect-ms']);
const RECOVERY_WAIT_MS = Number(args['recovery-wait-ms'] ?? DELIVER_MS);
const EMU = { host: '127.0.0.1', firestorePort: 8089, authPort: 9099 };

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = join(here, 'dist');
if (!existsSync(join(dist, 'index.html'))) throw new Error('先に npm run g0:build でページをビルドしてください');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => Promise<boolean>, timeoutMs: number, intervalMs = 50): Promise<number | null> {
  const start = Date.now();
  while (Date.now() - start <= timeoutMs) {
    if (await check()) return Date.now() - start;
    await sleep(intervalMs);
  }
  return null;
}
const token = (label: string) => `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// ビルドしたページを配信する。両方のクライアントが同じ配信元を開く。
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.map': 'application/json' };
const server = http.createServer((req, res) => {
  const path = join(dist, new URL(req.url ?? '/', 'http://x').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(dist) || !existsSync(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
  createReadStream(path).pipe(res);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/index.html`;

interface Client { browser: Browser; page: Page; uid: string; proxy?: CutProxy }

async function startClient(name: string, cache: 'memory' | 'persistent', withProxy: boolean): Promise<Client> {
  let proxy: CutProxy | undefined;
  const chromeArgs: string[] = [];
  let emulator: typeof EMU | undefined;
  if (target === 'staging' && withProxy) {
    proxy = await startCutProxy();
    chromeArgs.push(`--proxy-server=http://127.0.0.1:${proxy.port}`);
  }
  if (target === 'emulator') {
    emulator = { ...EMU };
    if (withProxy) {
      proxy = await startCutProxy({ host: EMU.host, port: EMU.firestorePort });
      emulator.firestorePort = proxy.port;
    }
  }
  const browser = await launchChrome(name, chromeArgs);
  const page = await browser.open(pageUrl);
  const init = await page.evaluate(`g0.init(${JSON.stringify({ target, cache, emulator })})`);
  return { browser, page, uid: init.uid, proxy };
}

async function stopClient(client: Client) {
  try {
    await Promise.race([client.page.evaluate('g0.close()'), sleep(4000)]);
  } catch {
    // 終了済み
  }
  await client.browser.close();
  await client.proxy?.close();
}

async function cut(a: Client, mode: Mode) {
  if (mode === 'sdk') await a.page.evaluate('g0.disableNetwork()');
  else if (mode === 'devtools') {
    await a.page.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  } else a.proxy!.cut(mode === 'proxy-reset' ? 'reset' : 'blackhole');
}

async function restore(a: Client, mode: Mode) {
  if (mode === 'sdk') await a.page.evaluate('g0.enableNetwork()');
  else if (mode === 'devtools') {
    await a.page.call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  } else a.proxy!.restore();
}

const delivered = (a: Client, value: string) => async () => (await a.page.evaluate(`g0.seenAt(${JSON.stringify(value)})`)) !== null;

async function trial(a: Client, b: Client, sid: string, mode: Mode, cutMs: number) {
  await a.page.evaluate(`g0.open(${JSON.stringify(sid)})`);
  const initialLoadMs = await until(async () => (await a.page.evaluate('g0.status()')).settled, DELIVER_MS);
  if (initialLoadMs === null) {
    return { initialLoadMs, error: 'initial load failed', status: await a.page.evaluate('g0.status()') };
  }

  const cutAt = Date.now();
  await cut(a, mode);
  const onLineDuringCut = (await a.page.evaluate('g0.status()')).onLine;
  await a.page.evaluate(`g0.startOfflineWrite(${JSON.stringify(sid)}, ${JSON.stringify(token('offline'))})`);
  // 切断中に B が書いた変更が、復帰の後に届くか（取りこぼし）。
  await sleep(Math.min(1000, cutMs / 2));
  const during = token('during');
  await b.page.evaluate(`g0.writeOther(${JSON.stringify(sid)}, ${JSON.stringify(during)})`);
  await sleep(Math.max(0, cutAt + cutMs - Date.now()));

  await restore(a, mode);
  const restoredAt = Date.now();
  // 停止の検知の評価用に、購読の状態を見張る。
  let settledAfterRestoreMs: number | null = null;
  const watch = (async () => {
    settledAfterRestoreMs = await until(async () => (await a.page.evaluate('g0.status()')).settled, DELIVER_MS + 2000, 100);
  })();

  await sleep(1000);
  const after = token('after');
  const write = await b.page.evaluate(`g0.writeOther(${JSON.stringify(sid)}, ${JSON.stringify(after)})`);
  const waited = await until(delivered(a, after), DELIVER_MS);
  const seenAt: number | null = await a.page.evaluate(`g0.seenAt(${JSON.stringify(after)})`);
  const duringSeenAt: number | null = await a.page.evaluate(`g0.seenAt(${JSON.stringify(during)})`);
  await watch;
  const stuck = waited === null;

  const recovery: { method: Recovery; deliveredMs: number | null; settledMs: number | null }[] = [];
  let recoveredBy: Recovery | null = null;
  if (stuck) {
    for (const method of recoveries) {
      const start = Date.now();
      if (method === 'resubscribe') await a.page.evaluate(`g0.resubscribe(${JSON.stringify(sid)})`);
      if (method === 'toggle') await a.page.evaluate('g0.toggleNetwork()');
      if (method === 'recreate') await a.page.evaluate(`g0.recreate(${JSON.stringify(sid)})`);
      const probe = token(`rec-${method}`);
      await b.page.evaluate(`g0.writeOther(${JSON.stringify(sid)}, ${JSON.stringify(probe)})`);
      const ok = await until(delivered(a, probe), RECOVERY_WAIT_MS);
      const settledMs = await until(async () => (await a.page.evaluate('g0.status()')).settled, 0);
      recovery.push({ method, deliveredMs: ok === null ? null : Date.now() - start, settledMs: settledMs === null ? null : Date.now() - start });
      if (ok !== null) {
        recoveredBy = method;
        break;
      }
    }
  }

  const status = await a.page.evaluate('g0.status()');
  const inSyncAfter = (status.inSync as number[]).find((t) => t >= restoredAt);
  return {
    initialLoadMs,
    onLineDuringCut,
    // B の書き込みの開始から、A が受け取るまで
    deliveredMs: seenAt === null ? null : seenAt - write.startedAt,
    stuck,
    // 復帰から、切断中の B の変更を A が受け取るまで
    duringDeliveredAfterRestoreMs: duringSeenAt === null ? null : Math.max(0, duringSeenAt - restoredAt),
    // 復帰から、3つの購読がすべてサーバーの内容（fromCache: false、未送信なし）になるまで
    settledAfterRestoreMs,
    inSyncAfterRestoreMs: inSyncAfter === undefined ? null : inSyncAfter - restoredAt,
    offlineWrite: status.offlineWrite && {
      ackedAfterRestoreMs: status.offlineWrite.ackedAt === null ? null : status.offlineWrite.ackedAt - restoredAt,
      error: status.offlineWrite.error,
    },
    recovery,
    recoveredBy,
    listeners: status.listeners.map((l: any) => ({ key: l.key, fromCache: l.fromCache, hasPendingWrites: l.hasPendingWrites })),
    errors: status.errors,
    browserEvents: status.events.map((e: any) => ({ type: e.type, afterCutMs: e.at - cutAt })),
    proxy: a.proxy?.stats(),
  };
}

function percentile(values: number[], p: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function summarize(rows: any[]) {
  const ok = rows.filter((r) => !r.error);
  const times = ok.filter((r) => r.deliveredMs !== null).map((r) => r.deliveredMs as number);
  const settle = ok.filter((r) => r.settledAfterRestoreMs !== null).map((r) => r.settledAfterRestoreMs as number);
  const detected = (r: any) => r.settledAfterRestoreMs === null || r.settledAfterRestoreMs > DETECT_MS;
  const recoveredBy: Record<string, number> = {};
  for (const r of ok) if (r.recoveredBy) recoveredBy[r.recoveredBy] = (recoveredBy[r.recoveredBy] ?? 0) + 1;
  return {
    trials: rows.length,
    errors: rows.length - ok.length,
    stuck: ok.filter((r) => r.stuck).length,
    duringNotDelivered: ok.filter((r) => r.duringDeliveredAfterRestoreMs === null).length,
    offlineWriteNotAcked: ok.filter((r) => r.offlineWrite?.ackedAfterRestoreMs === null).length,
    deliveredMs: { p50: percentile(times, 50), p95: percentile(times, 95), max: percentile(times, 100) },
    settledAfterRestoreMs: { p50: percentile(settle, 50), p95: percentile(settle, 95), max: percentile(settle, 100) },
    recoveredBy,
    unrecovered: ok.filter((r) => r.stuck && !r.recoveredBy).length,
    // 停止の検知の案: 復帰から DETECT_MS たっても購読がサーバーの内容に戻らない
    detector: {
      detectMs: DETECT_MS,
      truePositive: ok.filter((r) => r.stuck && detected(r)).length,
      falsePositive: ok.filter((r) => !r.stuck && detected(r)).length,
      falseNegative: ok.filter((r) => r.stuck && !detected(r)).length,
    },
  };
}

const startedAt = new Date();
const label = args.label ?? `${target}-${startedAt.toISOString().replace(/[:.]/g, '-')}`;
const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
const result: any = {
  target, startedAt: startedAt.toISOString(),
  settings: { modes, caches, cuts, trials, recoveries, deliverMs: DELIVER_MS, recoveryWaitMs: RECOVERY_WAIT_MS, detectMs: DETECT_MS },
  environment: {
    node: process.version, platform: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model,
    memoryGB: Math.round(os.totalmem() / 2 ** 30 * 10) / 10,
  },
  combinations: [] as any[],
};
const save = () => writeFileSync(join(outDir, `${label}.json`), `${JSON.stringify(result, null, 2)}\n`);

const b = await startClient('b', 'memory', false);
result.environment.chrome = b.browser.version;
result.writerUid = b.uid;
try {
  for (const cache of caches) {
    for (const mode of modes) {
      for (const cutMs of cuts) {
        const a = await startClient('a', cache, mode.startsWith('proxy'));
        const sid = `g0-${token(mode)}`;
        let combination: any;
        try {
          const { invite } = await a.page.evaluate(`g0.createSpace(${JSON.stringify(sid)})`);
          await b.page.evaluate(`g0.join(${JSON.stringify(sid)}, ${JSON.stringify(invite)})`);
          const rows: any[] = [];
          combination = { mode, cache, cutMs, sid, ownerUid: a.uid, rows, summary: {} as any };
          result.combinations.push(combination);
          for (let i = 0; i < trials; i++) {
            let row: any;
            try {
              row = await trial(a, b, sid, mode, cutMs);
            } catch (error) {
              row = { error: String(error) };
              await restore(a, mode).catch(() => undefined);
            }
            rows.push({ trial: i + 1, ...row });
            combination.summary = summarize(rows);
            save();
            console.log(`${cache} ${mode} cut=${cutMs}ms #${i + 1}: ${row.error ?? (row.stuck ? `停止 → ${row.recoveredBy ?? '回復せず'}` : `届いた ${row.deliveredMs}ms`)}`);
          }
          console.log(JSON.stringify({ mode, cache, cutMs, ...combination.summary }));
        } finally {
          if (combination && a.page.messages.length) combination.consoleMessages = a.page.messages.slice(-50);
          if (!args.keep) {
            try {
              const cleanup = await a.page.evaluate(`g0.cleanup(${JSON.stringify(sid)}, ${JSON.stringify([b.uid])})`);
              if (combination) combination.cleanup = cleanup;
              else result.orphanCleanup = [...(result.orphanCleanup ?? []), { sid, ...cleanup }];
            } catch (error) {
              if (combination) combination.cleanup = { error: String(error) };
            }
          }
          save();
          await stopClient(a);
        }
      }
    }
  }
} finally {
  result.finishedAt = new Date().toISOString();
  if (!args.keep) result.writerAccount = await b.page.evaluate('g0.deleteAccount()').catch((e: unknown) => String(e));
  save();
  await stopClient(b);
  server.close();
}
console.log(`結果: ${join(outDir, `${label}.json`)}`);
process.exit(0);
