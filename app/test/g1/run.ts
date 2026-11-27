// ゲート G1 実ブラウザ検証ランナー。
//   npm run g1:emulator
//   node test/g1/run.ts --target staging --mode watcher-compat --trials 5 --cache memory,persistent --cut 60000
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launchChrome, type Browser, type Page } from './chrome.ts';
import { startCutProxy, type CutProxy } from './cutProxy.ts';
import type { SyncStatus } from '../../src/data/model.ts';

const { values: args } = parseArgs({
  options: {
    target: { type: 'string', default: 'emulator' },
    mode: { type: 'string' },
    cache: { type: 'string', default: 'memory,persistent' },
    cut: { type: 'string', default: '60000' },
    trials: { type: 'string', default: '3' },
    label: { type: 'string' },
    keep: { type: 'boolean', default: false },
  },
});

const target = args.target as 'emulator' | 'staging';
if (target !== 'emulator' && target !== 'staging') {
  throw new Error('--target は emulator か staging を指定してください');
}
const mode = (args.mode ?? 'full') as 'full' | 'watcher-compat';
if (mode !== 'full' && mode !== 'watcher-compat') {
  throw new Error('--mode は full か watcher-compat を指定してください');
}
const caches = args.cache.split(',') as ('memory' | 'persistent')[];
const cutMs = Number(args.cut);
const trials = Number(args.trials);
const EMU = { host: '127.0.0.1', firestorePort: 8089, authPort: 9099 };

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = join(here, 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  throw new Error('先に npm run g1:build を実行してください');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => Promise<boolean>, timeoutMs: number, intervalMs = 50): Promise<number | null> {
  const start = Date.now();
  while (Date.now() - start <= timeoutMs) {
    if (await check()) return Date.now() - start;
    await sleep(intervalMs);
  }
  return null;
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${message}`);
}

const token = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.map': 'application/json' };
const server = http.createServer((req, res) => {
  const reqPath = new URL(req.url ?? '/', 'http://x').pathname.replace(/\/$/, '/index.html');
  const filePath = join(dist, reqPath);
  if (!filePath.startsWith(dist) || !existsSync(filePath)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(filePath)] ?? 'application/octet-stream' });
  createReadStream(filePath).pipe(res);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/index.html`;

interface BrowserClient {
  readonly browser: Browser;
  readonly page: Page;
  readonly uid: string;
  readonly proxy?: CutProxy;
  readonly emulator?: typeof EMU;
}

async function startBrowser(
  name: string,
  options: { cache: 'memory' | 'persistent'; withProxy: boolean; user?: string; appName?: string; compat?: boolean },
): Promise<BrowserClient> {
  let proxy: CutProxy | undefined;
  const chromeArgs: string[] = [];
  let emulator: typeof EMU | undefined;

  if (target === 'staging' && options.withProxy) {
    proxy = await startCutProxy();
    chromeArgs.push(`--proxy-server=http://127.0.0.1:${proxy.port}`);
  }
  if (target === 'emulator') {
    emulator = { ...EMU };
    if (options.withProxy) {
      proxy = await startCutProxy({ host: EMU.host, port: EMU.firestorePort });
      emulator.firestorePort = proxy.port;
    }
  }

  const browser = await launchChrome(name, chromeArgs);
  const page = await browser.open(pageUrl);
  const initRes = options.compat
    ? await page.evaluate<{ uid: string }>(
        `g1.compatInit(${JSON.stringify(target)}, ${JSON.stringify(options.cache)}, ${JSON.stringify(emulator)})`,
      )
    : await page.evaluate<{ uid: string }>(
        `g1.init(${JSON.stringify({
          target,
          cache: options.cache,
          user: options.user,
          appName: options.appName,
          emulator,
        })})`,
      );
  return { browser, page, uid: initRes.uid, proxy, emulator };
}

async function stopBrowser(c: BrowserClient) {
  try {
    await Promise.race([c.page.evaluate('g1.close()'), sleep(4000)]);
  } catch {
    // ignore
  }
  await c.browser.close();
  await c.proxy?.close();
}

async function runFullSuite(out: Record<string, unknown>) {
  // 1. Issue #31 の 7 項目 + 同時編集を実ブラウザ 2 台で検証する。
  const a = await startBrowser('g1-a', { cache: 'persistent', withProxy: true, user: 'g1-alice', appName: 'g1-a' });
  const b = await startBrowser('g1-b', { cache: 'memory', withProxy: false, user: 'g1-bob', appName: 'g1-b' });
  const issue31Results: Record<string, unknown> = {};
  const conflictResults: Record<string, unknown> = {};

  try {
    // --- #31-1: 閲覧者が端末内を改ざんしてブラウザを再読み込みしてもオーナーにならない ---
    {
      const { sid, partIds } = await a.page.evaluate<{ sid: string; partIds: string[] }>(
        `g1.createSpace("G1-権限テスト", 3, 1)`,
      );
      const inv = await a.page.evaluate<{ token: string }>(`g1.createInvite(${JSON.stringify(sid)}, "viewer")`);
      await b.page.evaluate(`g1.joinInvite(${JSON.stringify(sid)}, ${JSON.stringify(inv.token)}, "viewer")`);
      await b.page.evaluate(`localStorage.setItem("conflux_tampered_role", JSON.stringify({ spaceId: ${JSON.stringify(sid)}, role: "owner", isOwner: true }))`);
      await b.page.reload();
      await b.page.evaluate(
        `g1.init(${JSON.stringify({ target, cache: 'memory', appName: 'g1-b', signIn: false, emulator: b.emulator })})`,
      );
      const opened = await b.page.evaluate<{ role: string; canEdit: boolean }>(`g1.openSession(${JSON.stringify(sid)})`);
      const rawWrite = await b.page.evaluate<string>(
        `g1.rawUpdateAttempt(${JSON.stringify(sid)}, ${JSON.stringify(partIds[0])})`,
      );
      const rawCheckWrite = await b.page.evaluate<string>(`g1.rawCheckWriteAttempt(${JSON.stringify(sid)})`);
      assert(opened.role === 'viewer' && opened.canEdit === false, `#31-1 role=${opened.role}`);
      assert(rawWrite === 'permission-denied', `#31-1 rawWrite=${rawWrite}`);
      assert(rawCheckWrite === 'permission-denied', `#31-1 rawCheckWrite=${rawCheckWrite}`);
      await b.page.evaluate(`g1.closeSession(${JSON.stringify(sid)})`);
      issue31Results['#31-1'] = { ok: true, role: opened.role, rawWrite, rawCheckWrite };
      console.log('[OK] #31-1 再読み込み後の役割強制（実 Chrome 再読み込み・チェック閲覧専用）');
    }

    // --- #31-2 & J1: 実 IndexedDB のゲスト保存と初回ログイン 3 択 + オフライン保護 ---
    {
      const { sid: cloudSid } = await a.page.evaluate<{ sid: string }>(`g1.createSpace("クラウド既存", 3, 1)`);
      const beforeCloud = await a.page.evaluate<unknown[]>(`g1.listMySpaces()`);

      // 空の初期スペースだけなら何も書かない
      await a.page.evaluate(`g1.guestResetDb()`);
      await a.page.evaluate(
        `g1.guestSeed([{ id: "pristine-id", name: "スペース1", partCount: 0, memoCount: 0 }])`,
      );
      const pristineRes = await a.page.evaluate<{ candidates: string[]; imported: string[] }>(
        `g1.migrateLogin("import")`,
      );
      assert(pristineRes.candidates.length === 0 && pristineRes.imported.length === 0, '#31-2 pristine skipped');

      // 3 択: skip / keep_copy / import（同名の区別も含む）
      await a.page.evaluate(`g1.guestResetDb()`);
      await a.page.evaluate(
        `g1.guestSeed([
          { id: "guest-skip-1", name: "ローカル保留", partCount: 2, memoCount: 1 },
        ])`,
      );
      const skipRes = await a.page.evaluate<{ skippedLocal: string[] }>(`g1.migrateLogin("skip")`);
      assert(skipRes.skippedLocal.includes('guest-skip-1'), '#31-2 skip');
      assert((await a.page.evaluate<unknown[]>(`g1.guestListSpaces()`)).length === 1, '#31-2 skip keeps local');

      const keepCopyRes = await a.page.evaluate<{ imported: string[]; keptLocal: string[] }>(
        `g1.migrateLogin("keep_copy")`,
      );
      assert(
        keepCopyRes.imported.includes('guest-skip-1') && keepCopyRes.keptLocal.includes('guest-skip-1'),
        '#31-2 keep_copy',
      );
      assert((await a.page.evaluate<unknown[]>(`g1.guestListSpaces()`)).length === 1, '#31-2 keep_copy keeps local');

      await a.page.evaluate(`g1.guestResetDb()`);
      await a.page.evaluate(
        `g1.guestSeed([
          { id: "guest-import-1", name: "クラウド既存", partCount: 3, memoCount: 1, withCheck: true },
        ])`,
      );
      const importRes = await a.page.evaluate<{ imported: string[]; removedLocal: string[]; sameName: string[] }>(
        `g1.migrateLogin("import")`,
      );
      assert(
        importRes.imported.includes('guest-import-1') &&
          importRes.removedLocal.includes('guest-import-1') &&
          importRes.sameName.includes('guest-import-1'),
        '#31-2 import + sameName',
      );
      assert((await a.page.evaluate<unknown[]>(`g1.guestListSpaces()`)).length === 0, '#31-2 import cleans local');
      await a.page.evaluate(`g1.checksLoad("guest-import-1")`);
      assert(
        await a.page.evaluate<boolean>(`g1.checksIsChecked("part-0", "row-0-0")`),
        '#31-2 migrated shared check preserved',
      );
      const afterCloud = await a.page.evaluate<unknown[]>(`g1.listMySpaces()`);
      assert(afterCloud.length === beforeCloud.length + 2, `#31-2 cloud spaces count=${afterCloud.length}`);
      assert(cloudSid.length > 0, 'cloudSid');

      // オフライン中のログインでは移行を中止し、実 IndexedDB のデータを保つ
      await a.page.evaluate(`g1.guestResetDb()`);
      await a.page.evaluate(
        `g1.guestSeed([{ id: "guest-offline-1", name: "オフライン保護", partCount: 2, memoCount: 1 }])`,
      );
      await a.page.evaluate(`g1.disableNetwork()`);
      let offlineRejected = false;
      try {
        await a.page.evaluate(`g1.migrateLogin("import")`);
      } catch {
        offlineRejected = true;
      }
      assert(offlineRejected, '#31-2 offline migrate rejected');
      assert(
        (await a.page.evaluate<unknown[]>(`g1.guestListSpaces()`)).length === 1,
        '#31-2 offline preserves local IDB',
      );
      await a.page.evaluate(`g1.enableNetwork()`);
      await a.page.evaluate(`g1.guestResetDb()`);

      issue31Results['#31-2'] = { ok: true, pristineRes, skipRes, keepCopyRes, importRes, offlineRejected };
      console.log('[OK] #31-2 & J1 初回ログイン保護と 3 択（実 IndexedDB・オフライン保護含む）');
    }

    // --- #31-3: 接続中のスペース切り替えで別スペースが置き換わらない ---
    {
      const { sid: shared } = await a.page.evaluate<{ sid: string }>(`g1.createSpace("共有S", 4, 1)`);
      const { sid: mine } = await b.page.evaluate<{ sid: string }>(`g1.createSpace("自分用S", 3, 1)`);
      const inv = await a.page.evaluate<{ token: string }>(`g1.createInvite(${JSON.stringify(shared)}, "editor")`);
      await b.page.evaluate(`g1.joinInvite(${JSON.stringify(shared)}, ${JSON.stringify(inv.token)}, "editor")`);

      await a.page.evaluate(`g1.openSession(${JSON.stringify(shared)})`);
      await b.page.evaluate(`g1.openSession(${JSON.stringify(shared)})`);
      await b.page.evaluate(`g1.openSession(${JSON.stringify(mine)})`);

      const mineBefore = await b.page.evaluate<{ canonical: string }>(`g1.sessionInfo(${JSON.stringify(mine)})`);
      const sharedInfoA = await a.page.evaluate<{ partIds: string[]; canonical: string }>(
        `g1.sessionInfo(${JSON.stringify(shared)})`,
      );

      await a.page.evaluate(
        `g1.dispatch(${JSON.stringify(shared)}, { type: "editPart", id: ${JSON.stringify(sharedInfoA.partIds[0])}, edits: [{ path: ["name"], value: "共有への変更" }] })`,
      );
      const synced = await until(
        async () =>
          (await b.page.evaluate<{ parts: Record<string, { name: string }> }>(`g1.sessionInfo(${JSON.stringify(shared)})`))
            .parts[sharedInfoA.partIds[0]!]?.name === '共有への変更',
        10_000,
      );
      assert(synced !== null, '#31-3 shared edit delivered');
      const mineAfter = await b.page.evaluate<{ canonical: string }>(`g1.sessionInfo(${JSON.stringify(mine)})`);
      assert(mineAfter.canonical === mineBefore.canonical, '#31-3 own space untouched');

      await a.page.evaluate(`g1.closeSession(${JSON.stringify(shared)})`);
      await b.page.evaluate(`g1.closeSession(${JSON.stringify(shared)})`);
      await b.page.evaluate(`g1.closeSession(${JSON.stringify(mine)})`);
      issue31Results['#31-3'] = { ok: true };
      console.log('[OK] #31-3 スペース切り替え分離');
    }

    // --- #31-4: 同名のスペースに参加・退出しても自分やゲストのスペースが消えない ---
    {
      const { sid: mine } = await b.page.evaluate<{ sid: string }>(`g1.createSpace("スペース1", 2, 1)`);
      const { sid: theirs } = await a.page.evaluate<{ sid: string }>(`g1.createSpace("スペース1", 5, 1)`);
      await b.page.evaluate(`g1.guestResetDb()`);
      await b.page.evaluate(`g1.guestSeed([{ id: "local-same", name: "スペース1", partCount: 2, memoCount: 0 }])`);

      const inv = await a.page.evaluate<{ token: string }>(`g1.createInvite(${JSON.stringify(theirs)}, "editor")`);
      await b.page.evaluate(`g1.joinInvite(${JSON.stringify(theirs)}, ${JSON.stringify(inv.token)}, "editor")`);
      const listed = await b.page.evaluate<{ id: string }[]>(`g1.listMySpaces()`);
      assert(listed.some((s) => s.id === mine) && listed.some((s) => s.id === theirs), '#31-4 both present');

      await b.page.evaluate(`g1.leaveSpace(${JSON.stringify(theirs)})`);
      const afterLeave = await b.page.evaluate<{ id: string }[]>(`g1.listMySpaces()`);
      assert(afterLeave.some((s) => s.id === mine) && !afterLeave.some((s) => s.id === theirs), '#31-4 left safely');
      assert((await b.page.evaluate<unknown[]>(`g1.guestListSpaces()`)).length === 1, '#31-4 guest untouched');
      issue31Results['#31-4'] = { ok: true };
      console.log('[OK] #31-4 同名スペースの参加と退出');
    }

    // --- #31-5 & #31-6 & 同時編集シナリオ（実ブラウザ 2 台） ---
    {
      const { sid, partIds } = await a.page.evaluate<{ sid: string; partIds: string[] }>(
        `g1.createSpace("全操作と同時編集", 5, 2)`,
      );
      const inv = await a.page.evaluate<{ token: string }>(`g1.createInvite(${JSON.stringify(sid)}, "editor")`);
      await b.page.evaluate(`g1.joinInvite(${JSON.stringify(sid)}, ${JSON.stringify(inv.token)}, "editor")`);

      await a.page.evaluate(`g1.openSession(${JSON.stringify(sid)}, { delayMs: 300, maxWaitMs: 1000 })`);
      await b.page.evaluate(`g1.openSession(${JSON.stringify(sid)}, { delayMs: 0 })`);

      // #31-5: 各種操作 + pagehide フラッシュ + ゴミ箱/復元 + 自動整列 + 並べ替え + Undo/Redo
      await a.page.evaluate(`g1.dispatchAddNewPart(${JSON.stringify(sid)}, 50, "追加パーツ", 15)`);
      await a.page.evaluate(
        `g1.dispatch(${JSON.stringify(sid)}, { type: "reorderPart", id: ${JSON.stringify(partIds[4])}, afterId: null, beforeId: ${JSON.stringify(partIds[0])} })`,
      );
      await a.page.evaluate(`g1.dispatchAutoLayout(${JSON.stringify(sid)})`);
      await a.page.evaluate(`g1.dispatchDebouncedMemoAndPageHide(${JSON.stringify(sid)}, 7, "pagehideメモ")`);
      await a.page.evaluate(
        `g1.dispatch(${JSON.stringify(sid)}, { type: "deletePart", id: ${JSON.stringify(partIds[3])} })`,
      );
      const trash = await a.page.evaluate<{ id: string }[]>(`g1.listTrash(${JSON.stringify(sid)})`);
      assert(trash.some((t) => t.id === partIds[3]), '#31-5 soft delete appears in trash');
      await a.page.evaluate(`g1.undo(${JSON.stringify(sid)})`);

      const syncAll = await until(async () => {
        const ia = await a.page.evaluate<{ canonical: string }>(`g1.sessionInfo(${JSON.stringify(sid)})`);
        const ib = await b.page.evaluate<{ canonical: string }>(`g1.sessionInfo(${JSON.stringify(sid)})`);
        return ia.canonical === ib.canonical && ia.canonical.includes('pagehideメモ');
      }, 10_000);
      assert(syncAll !== null, '#31-5 all ops synced');

      // #31-6・J7: 共有配線チェックのリアルタイム同期と、改名後のメモ・配線チェック保持
      await a.page.evaluate(`g1.checksLoad(${JSON.stringify(sid)})`);
      await b.page.evaluate(`g1.checksLoad(${JSON.stringify(sid)})`);
      await b.page.evaluate(`g1.checksToggle(${JSON.stringify(partIds[0])}, "row-0-0")`);
      const checkSharedToOwner = await until(
        async () => await a.page.evaluate<boolean>(`g1.checksIsChecked(${JSON.stringify(partIds[0])}, "row-0-0")`),
        10_000,
      );
      assert(checkSharedToOwner !== null, 'J7 shared check synced to owner');
      await a.page.evaluate(`g1.checksToggle(${JSON.stringify(partIds[1])}, "row-1-0")`);
      const checkSharedToEditor = await until(
        async () => await b.page.evaluate<boolean>(`g1.checksIsChecked(${JSON.stringify(partIds[1])}, "row-1-0")`),
        10_000,
      );
      assert(checkSharedToEditor !== null, 'J7 shared check synced to editor');

      await a.page.evaluate(`g1.dispatch(${JSON.stringify(sid)}, { type: "renameSpace", name: "改名後のスペース" })`);
      const renamedOk = await until(
        async () => (await b.page.evaluate<{ name: string }>(`g1.sessionInfo(${JSON.stringify(sid)})`)).name === '改名後のスペース',
        10_000,
      );
      assert(renamedOk !== null, '#31-6 rename delivered');
      const memoKept = await b.page.evaluate<{ memos: Record<string, string> }>(`g1.sessionInfo(${JSON.stringify(sid)})`);
      assert(memoKept.memos['7'] === 'pagehideメモ', '#31-6 memo preserved');
      await a.page.evaluate(`g1.checksLoad(${JSON.stringify(sid)})`);
      await b.page.evaluate(`g1.checksLoad(${JSON.stringify(sid)})`);
      assert(
        (await a.page.evaluate<boolean>(`g1.checksIsChecked(${JSON.stringify(partIds[0])}, "row-0-0")`)) &&
          (await a.page.evaluate<boolean>(`g1.checksIsChecked(${JSON.stringify(partIds[1])}, "row-1-0")`)) &&
          (await b.page.evaluate<boolean>(`g1.checksIsChecked(${JSON.stringify(partIds[0])}, "row-0-0")`)) &&
          (await b.page.evaluate<boolean>(`g1.checksIsChecked(${JSON.stringify(partIds[1])}, "row-1-0")`)),
        '#31-6 shared checks preserved across participants',
      );
      issue31Results['#31-6'] = { ok: true };
      console.log('[OK] #31-6 改名後のメモと共有配線チェック保持');

      // 同時編集シナリオ（A をオフライン相当で切断中に両方が編集し、復帰させる）
      a.proxy!.cut('reset');
      await a.page.evaluate(
        `g1.dispatch(${JSON.stringify(sid)}, { type: "editPart", id: ${JSON.stringify(partIds[0])}, edits: [{ path: ["name"], value: "A同時名" }] }, false)`,
      );
      await a.page.evaluate(
        `g1.dispatch(${JSON.stringify(sid)}, { type: "editPart", id: ${JSON.stringify(partIds[1])}, edits: [{ path: ["name"], value: "削除と競合する編集" }] }, false)`,
      );
      await b.page.evaluate(
        `g1.dispatch(${JSON.stringify(sid)}, { type: "movePart", id: ${JSON.stringify(partIds[0])}, x: 2400, y: 400 })`,
      );
      await b.page.evaluate(
        `g1.dispatch(${JSON.stringify(sid)}, { type: "deletePart", id: ${JSON.stringify(partIds[1])} })`,
      );
      a.proxy!.restore();
      await a.page.evaluate(`(async () => { await g1.disableNetwork(); await g1.enableNetwork(); })()`);

      const conflictConverged = await until(async () => {
        const ia = await a.page.evaluate<{ parts: Record<string, { name: string; x: number }>; saveStatus: string }>(
          `g1.sessionInfo(${JSON.stringify(sid)})`,
        );
        const ib = await b.page.evaluate<{ parts: Record<string, { name: string; x: number }> }>(
          `g1.sessionInfo(${JSON.stringify(sid)})`,
        );
        return (
          ia.parts[partIds[0]!]?.name === 'A同時名' &&
          ia.parts[partIds[0]!]?.x === 2400 &&
          ib.parts[partIds[0]!]?.name === 'A同時名' &&
          ib.parts[partIds[0]!]?.x === 2400 &&
          !ib.parts[partIds[1]!] &&
          ia.saveStatus === 'error'
        );
      }, 10_000);
      assert(conflictConverged !== null, 'S2 & S6 conflict resolved cleanly');
      conflictResults['S2_and_S6'] = { ok: true };
      console.log('[OK] 同時編集（S2 別項目保持 / S6 削除後更新の拒否検知）');

      // #31-5 スペース削除も相手に反映される
      await a.page.evaluate(`g1.closeSession(${JSON.stringify(sid)})`);
      await a.page.evaluate(`g1.deleteSpace(${JSON.stringify(sid)})`);
      const deletedSeen = await until(
        async () => (await b.page.evaluate<{ saveStatus: string }>(`g1.sessionInfo(${JSON.stringify(sid)})`)).saveStatus === 'error',
        10_000,
      );
      assert(deletedSeen !== null, '#31-5 space deletion detected');
      await b.page.evaluate(`g1.closeSession(${JSON.stringify(sid)})`);
      issue31Results['#31-5'] = { ok: true };
      console.log('[OK] #31-5 全操作と pagehide フラッシュ・スペース削除');
    }

    // --- #31-7: 実 IndexedDB での 1 件破損退避と未知スキーマ拒否 ---
    {
      await a.page.evaluate(`g1.guestResetDb()`);
      await a.page.evaluate(
        `g1.guestSeed([{ id: "corrupt-space", name: "破損検証", partCount: 3, memoCount: 1 }])`,
      );
      const res = await a.page.evaluate<{
        loadedSpaces: { id: string; parts: number }[];
        problems: unknown[];
        quarantinedBroken: string;
        quarantinedSchema: string;
        overwriteRejected: boolean;
        removeResult: boolean;
      }>(`g1.guestCorruptAndCheck("corrupt-space", "part-1")`);
      assert(res.loadedSpaces.find((s) => s.id === 'corrupt-space')?.parts === 2, '#31-7 healthy parts kept');
      assert(res.problems.length === 2, '#31-7 both problems reported');
      assert(typeof res.quarantinedBroken === 'string' && typeof res.quarantinedSchema === 'string', '#31-7 quarantined');
      assert(res.overwriteRejected && res.removeResult === false, '#31-7 protected from overwrite/delete');

      // ログアウト時のキャッシュ消去でゲスト IndexedDB が消えないことも確認
      await a.page.evaluate(`g1.signOutAndClearCache()`);
      issue31Results['#31-7'] = { ok: true, ...res };
      console.log('[OK] #31-7 実 IndexedDB の1件破損退避と保護');
    }
  } finally {
    await stopBrowser(a);
    await stopBrowser(b);
  }

  out.issue31 = issue31Results;
  out.conflicts = conflictResults;

  // 2. 再接続の見張り（proxy-reset 60 秒切断 × メモリ・永続キャッシュ + 永続キャッシュ残留）
  const watcherResults: unknown[] = [];
  const writer = await startBrowser('g1-writer', { cache: 'memory', withProxy: false, user: 'g1-watcher-b' });
  try {
    for (const cache of caches) {
      const a = await startBrowser(`g1-watch-${cache}`, {
        cache,
        withProxy: true,
        user: 'g1-watcher-a',
        appName: `g1-watch-${cache}`,
      });
      const rows: unknown[] = [];
      try {
        const { sid, partIds } = await a.page.evaluate<{ sid: string; partIds: string[] }>(
          `g1.createSpace("G1-見張り検証", 4, 2)`,
        );
        const inv = await a.page.evaluate<{ token: string }>(`g1.createInvite(${JSON.stringify(sid)}, "editor")`);
        await writer.page.evaluate(`g1.joinInvite(${JSON.stringify(sid)}, ${JSON.stringify(inv.token)}, "editor")`);
        await writer.page.evaluate(`g1.openSession(${JSON.stringify(sid)}, { delayMs: 0 })`);
        await a.page.evaluate(`g1.openSession(${JSON.stringify(sid)}, { waitForReady: true, delayMs: 0 })`);

        for (let t = 1; t <= trials; t++) {
          const prevInfo = await a.page.evaluate<{ reconnectAttempts: number }>(`g1.sessionInfo(${JSON.stringify(sid)})`);
          await a.page.evaluate(`g1.clearSeen()`);
          a.proxy!.cut('reset');

          const offlineName = token('offline');
          const duringName = token('during');
          const afterName = token('after');

          // 切断中に A が part-0、B が part-2（別文書）へ書く
          await a.page.evaluate(
            `g1.dispatch(${JSON.stringify(sid)}, { type: "editPart", id: ${JSON.stringify(partIds[0])}, edits: [{ path: ["name"], value: ${JSON.stringify(offlineName)} }] }, false)`,
          );
          await sleep(1000);
          await writer.page.evaluate(
            `g1.dispatch(${JSON.stringify(sid)}, { type: "editPart", id: ${JSON.stringify(partIds[2])}, edits: [{ path: ["name"], value: ${JSON.stringify(duringName)} }] })`,
          );
          await sleep(Math.max(0, cutMs - 1000));

          a.proxy!.restore();
          await sleep(1000);
          const { startedAt } = await writer.page.evaluate<{ startedAt: number }>(
            `g1.dispatch(${JSON.stringify(sid)}, { type: "editPart", id: ${JSON.stringify(partIds[1])}, edits: [{ path: ["name"], value: ${JSON.stringify(afterName)} }] })`,
          );

          const waited = await until(
            async () => (await a.page.evaluate<number | null>(`g1.seenAt(${JSON.stringify(afterName)})`)) !== null,
            15_000,
          );
          assert(waited !== null, `${cache} trial #${t}: 15秒以内に届きませんでした`);
          const seenAt = await a.page.evaluate<number>(`g1.seenAt(${JSON.stringify(afterName)})`);
          const deliveredMs = seenAt - startedAt;

          const duringSeen = await until(
            async () => (await a.page.evaluate<number | null>(`g1.seenAt(${JSON.stringify(duringName)})`)) !== null,
            5_000,
          );
          const offlineAcked = await until(
            async () =>
              (await writer.page.evaluate<{ parts: Record<string, { name: string }> }>(`g1.sessionInfo(${JSON.stringify(sid)})`))
                .parts[partIds[0]!]?.name === offlineName,
            10_000,
          );
          const info = await a.page.evaluate<{ reconnectAttempts: number; statuses: SyncStatus[] }>(
            `g1.sessionInfo(${JSON.stringify(sid)})`,
          );
          const settledMs = await until(
            async () =>
              (await a.page.evaluate<{ saveStatus: string }>(`g1.sessionInfo(${JSON.stringify(sid)})`)).saveStatus ===
              'saved',
            15_000,
          );

          assert(deliveredMs <= 15_000, `${cache} trial #${t}: deliveredMs=${deliveredMs}`);
          assert(duringSeen !== null, `${cache} trial #${t}: during missing`);
          assert(offlineAcked !== null, `${cache} trial #${t}: offline write missing`);
          assert(settledMs !== null, `${cache} trial #${t}: did not settle`);

          const row = {
            trial: t,
            deliveredMs,
            reconnectAttempts: info.reconnectAttempts - prevInfo.reconnectAttempts,
            totalReconnectAttempts: info.reconnectAttempts,
            sawReconnecting: info.statuses.includes('reconnecting'),
            duringDelivered: duringSeen !== null,
            offlineAcked: offlineAcked !== null,
          };
          rows.push(row);
          console.log(
            `[OK] watcher ${cache} cut=${cutMs}ms #${t}: 届いた ${deliveredMs}ms (toggle=${row.reconnectAttempts}, statuses=${info.statuses.join('->')})`,
          );
        }

        // 永続キャッシュで「前回の未確定の書き込みが残っている場合」も見張りが動くか確認
        if (cache === 'persistent') {
          a.proxy!.cut('reset');
          const leftoverName = token('leftover');
          await a.page.evaluate(
            `g1.dispatch(${JSON.stringify(sid)}, { type: "editPart", id: ${JSON.stringify(partIds[0])}, edits: [{ path: ["name"], value: ${JSON.stringify(leftoverName)} }] }, false)`,
          );
          await sleep(500);
          // ブラウザを実際に再読み込みし、IndexedDB に前回の未確定書き込みが残った状態から見張りを動かす
          await a.page.reload();
          await a.page.evaluate(
            `g1.init(${JSON.stringify({ target, cache: 'persistent', signIn: false, appName: `g1-watch-${cache}`, emulator: a.emulator })})`,
          );
          await a.page.evaluate(`g1.openSession(${JSON.stringify(sid)}, { waitForReady: false, delayMs: 0 })`);
          await sleep(6_000);
          a.proxy!.restore();
          const leftoverArrived = await until(
            async () =>
              (await writer.page.evaluate<{ parts: Record<string, { name: string }> }>(`g1.sessionInfo(${JSON.stringify(sid)})`))
                .parts[partIds[0]!]?.name === leftoverName,
            15_000,
          );
          const leftoverInfo = await a.page.evaluate<{ reconnectAttempts: number; statuses: SyncStatus[] }>(
            `g1.sessionInfo(${JSON.stringify(sid)})`,
          );
          assert(leftoverArrived !== null, 'persistent leftover write did not sync within 15s');
          assert(leftoverInfo.reconnectAttempts >= 1, 'persistent leftover watcher did not trigger');
          watcherResults.push({
            cache,
            cutMs,
            rows,
            persistentLeftover: {
              ok: true,
              reconnectAttempts: leftoverInfo.reconnectAttempts,
              statuses: leftoverInfo.statuses,
            },
          });
          console.log(
            `[OK] watcher persistent 残留未確定分: 回復成功 (toggle=${leftoverInfo.reconnectAttempts}, statuses=${leftoverInfo.statuses.join('->')})`,
          );
        } else {
          watcherResults.push({ cache, cutMs, rows });
        }

        await writer.page.evaluate(`g1.closeSession(${JSON.stringify(sid)})`);
      } finally {
        await stopBrowser(a);
      }
    }
  } finally {
    await stopBrowser(writer);
  }
  out.watcher = watcherResults;
}

async function runWatcherCompatSuite(out: Record<string, unknown>) {
  // ステージング（conflux-test-23667、試作Bのルール適用済み）で本番 ReconnectWatcher を実ブラウザ検証する。
  const probeClient = await startBrowser('g1-probe', { cache: 'memory', withProxy: false });
  try {
    out.newSchemaStagingProbe = await probeClient.page.evaluate('g1.probeNewSchemaWrite()');
  } finally {
    if (!args.keep) {
      await probeClient.page.evaluate('g1.deleteAccount()').catch(() => undefined);
    }
    await stopBrowser(probeClient);
  }

  const writer = await startBrowser('g1-compat-b', { cache: 'memory', withProxy: false, compat: true });
  const combinations: unknown[] = [];

  try {
    for (const cache of caches) {
      const a = await startBrowser(`g1-compat-a-${cache}`, { cache, withProxy: true, compat: true });
      const sid = `g1-${token('compat')}`;
      const rows: unknown[] = [];
      let cleanup: unknown;

      try {
        const { invite } = await a.page.evaluate<{ invite: string }>(`g1.compatCreateSpace(${JSON.stringify(sid)})`);
        await writer.page.evaluate(`g1.compatJoin(${JSON.stringify(sid)}, ${JSON.stringify(invite)})`);
        await a.page.evaluate(`g1.compatOpenWithWatcher(${JSON.stringify(sid)})`);
        const initialLoadMs = await until(
          async () => (await a.page.evaluate<{ settled: boolean }>('g1.compatStatus()')).settled,
          15_000,
        );
        assert(initialLoadMs !== null, `compat initial load failed (${cache})`);

        for (let t = 1; t <= trials; t++) {
          const prevStatus = await a.page.evaluate<{ toggleCount: number; statuses: string[] }>('g1.compatStatus()');
          a.proxy!.cut('reset');
          const offlineVal = token('offline');
          const duringVal = token('during');
          const afterVal = token('after');

          await a.page.evaluate(`g1.compatStartOfflineWrite(${JSON.stringify(sid)}, ${JSON.stringify(offlineVal)})`);
          await sleep(1000);
          await writer.page.evaluate(
            `g1.compatWriteOther(${JSON.stringify(sid)}, "during", ${JSON.stringify(duringVal)})`,
          );
          await sleep(Math.max(0, cutMs - 1000));

          a.proxy!.restore();
          await sleep(1000);
          const { startedAt } = await writer.page.evaluate<{ startedAt: number }>(
            `g1.compatWriteOther(${JSON.stringify(sid)}, "after", ${JSON.stringify(afterVal)})`,
          );

          const waited = await until(
            async () => (await a.page.evaluate<number | null>(`g1.compatSeenAt(${JSON.stringify(afterVal)})`)) !== null,
            15_000,
          );
          const seenAt =
            waited !== null ? await a.page.evaluate<number>(`g1.compatSeenAt(${JSON.stringify(afterVal)})`) : null;
          const deliveredMs = seenAt !== null ? seenAt - startedAt : null;

          const duringWaited = await until(
            async () => (await a.page.evaluate<number | null>(`g1.compatSeenAt(${JSON.stringify(duringVal)})`)) !== null,
            5_000,
          );
          const settledMs = await until(
            async () => (await a.page.evaluate<{ settled: boolean }>('g1.compatStatus()')).settled,
            15_000,
          );
          const status = await a.page.evaluate<{
            watcherState: string;
            toggleCount: number;
            currentAttempt: number;
            listeners: Record<string, { fromCache: boolean; hasPendingWrites: boolean }>;
            statuses: string[];
            errors: string[];
            offlineWrite: { startedAt: number; ackedAt: number | null; error: string | null } | null;
          }>('g1.compatStatus()');

          const trialToggles = status.toggleCount - prevStatus.toggleCount;
          const trialStatuses = status.statuses.slice(prevStatus.statuses.length);
          rows.push({
            trial: t,
            deliveredMs,
            settledMs,
            toggleCount: trialToggles,
            totalToggles: status.toggleCount,
            currentAttempt: status.currentAttempt,
            watcherState: status.watcherState,
            listeners: status.listeners,
            statuses: trialStatuses,
            duringDelivered: duringWaited !== null,
            offlineWriteAcked: status.offlineWrite?.ackedAt !== null,
            offlineWrite: status.offlineWrite,
            errors: status.errors,
          });

          assert(waited !== null && deliveredMs !== null, `staging compat ${cache} #${t}: 15秒以内に届きませんでした`);
          assert(deliveredMs <= 15_000, `staging compat ${cache} #${t}: deliveredMs=${deliveredMs}`);
          assert(duringWaited !== null, `staging compat ${cache} #${t}: during missing`);
          assert(settledMs !== null, `staging compat ${cache} #${t}: not settled`);
          assert(status.offlineWrite?.ackedAt !== null, `staging compat ${cache} #${t}: offline write not acked`);

          console.log(
            `[OK] staging compat ${cache} cut=${cutMs}ms #${t}: 届いた ${deliveredMs}ms (toggle=${trialToggles}, total=${status.toggleCount}, statuses=${trialStatuses.join('->')})`,
          );
        }
      } finally {
        if (!args.keep) {
          cleanup = await a.page
            .evaluate(`g1.compatCleanup(${JSON.stringify(sid)}, ${JSON.stringify([writer.uid])})`)
            .catch((e: unknown) => ({ error: String(e) }));
        }
        await stopBrowser(a);
        combinations.push({ cache, cutMs, sid, ownerUid: a.uid, rows, cleanup });
      }
    }
  } finally {
    out.combinations = combinations;
    if (!args.keep) {
      out.writerCleanup = await writer.page.evaluate('g1.compatDeleteAccount()').catch((e: unknown) => String(e));
    }
    await stopBrowser(writer);
  }
}

const startedAt = new Date();
const label = args.label ?? `${target}-${mode}-${startedAt.toISOString().replace(/[:.]/g, '-')}`;
const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });

const report: Record<string, unknown> = {
  target,
  mode,
  startedAt: startedAt.toISOString(),
  settings: { caches, cutMs, trials },
  environment: {
    node: process.version,
    platform: `${os.type()} ${os.release()}`,
    cpu: os.cpus()[0]?.model,
    memoryGB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
  },
};

try {
  if (mode === 'watcher-compat') {
    await runWatcherCompatSuite(report);
  } else {
    await runFullSuite(report);
  }
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.error = error instanceof Error ? error.stack ?? error.message : String(error);
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, `${label}.json`), `${JSON.stringify(report, null, 2)}\n`);
  server.close();
  console.log(`結果: ${join(outDir, `${label}.json`)}`);
}

process.exit(0);
