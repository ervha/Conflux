// 同時編集の結果。(1) 順序を指定した衝突の一覧、(2) 遅延のある状態で2台が別々の項目を編集し続ける。
import { toChanges } from '../src/commands.ts';
import { clearEmulatorData, createClient } from '../src/emulator.ts';
import { makeBoard } from '../src/generate.ts';
import { open, seed, txHooks } from '../src/layouts.ts';
import { orderedConnects, orderedParts } from '../src/model.ts';
import { startProxy } from '../src/netProxy.ts';
import { SCENARIOS, STRATEGIES, runScenario, type RunResult } from '../src/scenarios.ts';
import { createInvite, join, randomToken } from '../src/sharing.ts';
import { environment, quantile, round, save, sleep } from './util.ts';

await clearEmulatorData();
const env = environment();
const part = process.argv[2];

if (part === 'matrix') {
  const links = { A: await startProxy(0), B: await startProxy(0) };
  const a = await createClient('a', { user: 'alice', firestorePort: links.A.port });
  const b = await createClient('b', { user: 'bob', firestorePort: links.B.port });
  const observer = await createClient('observer', { user: 'carol' });
  const matrix: RunResult[] = [];
  for (const { id, strategy } of STRATEGIES) {
    for (const scenario of SCENARIOS) {
      for (const first of ['A', 'B'] as const) {
        const timeout = sleep(30_000).then(() => { throw new Error(`hang: ${id} ${scenario.id} ${first}`); });
        matrix.push(await Promise.race([runScenario({ a, b, observer, links }, strategy, id, scenario, first), timeout]));
      }
    }
    console.log(`matrix ${id} done`);
  }
  save('concurrency-matrix', {
    environment: env,
    strategies: STRATEGIES,
    scenarios: SCENARIOS.map((s) => ({ id: s.id, title: s.title, a: s.a.label, b: s.b.label })),
    matrix,
  });
  const mark = { 反映: '○', 通知なしで消失: '×', '拒否（検知できる）': '拒' } as const;
  console.log(['場面', ...STRATEGIES.map((s) => s.id)].join(' | '));
  for (const scenario of SCENARIOS) {
    const cells = STRATEGIES.map((s) => (['A', 'B'] as const).map((first) => {
      const r = matrix.find((m) => m.strategy === s.id && m.scenario === scenario.id && m.first === first)!;
      return `${mark[r.a]}${mark[r.b]}${r.brokenParts ? '壊' : ''}${r.converged ? '' : '不一致'}`;
    }).join(' / '));
    console.log([`${scenario.id} ${scenario.title}`, ...cells].join(' | '));
  }
  process.exit(0);
}

// --- 流しっぱなし ---
// エミュレータの全件送り直し（watch-probe.ts）で通信が詰まらないように、盤面は小さくする。
const PARTS = 10;
const ROUNDS = 6;
const OPS = PARTS * ROUNDS;
const INTERVAL_MS = 40;
const RTT = 100;
const RUNS = 3;
const free: object[] = [];

const only = process.argv.slice(3);
for (const { id, strategy } of STRATEGIES.filter((s) => !only.length || only.includes(s.id))) {
  const runs: { silentLost: number; rejected: number; kept: number; txAttempts: number; ackMedianMs: number; ackP95Ms: number; errorCodes: Record<string, number> }[] = [];
  for (let run = 0; run < RUNS; run++) {
    const proxies = [await startProxy(RTT), await startProxy(RTT)];
    const users = [
      await createClient('a', { user: 'alice', firestorePort: proxies[0]!.port }),
      await createClient('b', { user: 'bob', firestorePort: proxies[1]!.port }),
    ];
    const reader = await createClient('reader', { user: 'alice' });
    const sid = randomToken();
    const board = makeBoard(PARTS, 0);
    await seed(reader, sid, board, strategy);
    await join(users[1]!, await createInvite(reader, sid, 'editor'));
    const handles = users.map((u) => open(u, sid, strategy));
    await Promise.all(handles.map((h) => h.ready));
    let txAttempts = 0;
    txHooks.afterRead = async () => void (txAttempts += 1);

    const parts = orderedParts(board);
    // 同じ番号の操作は、同じパーツの別の項目を触る。2台が触る項目は重ならない。
    const pathsA = ['name', 'description', 'textEffect', 'soundEffect', 'actionType', 'mineDirection'];
    const pathsB = ['x', 'y', 'delaySeconds', 'targetCount', 'timerSeconds', 'label'];
    const slot = (side: number, i: number) => {
      const part = parts[i % PARTS]!;
      const field = (side === 0 ? pathsA : pathsB)[Math.floor(i / PARTS)]!;
      if (side === 0) return { part, path: [field], value: `A-${i}` as string | number };
      return field === 'label'
        ? { part, path: ['connects', orderedConnects(part)[0]![0], 'label'], value: `B-${i}` }
        : { part, path: [field], value: 5000 + i };
    };
    const acks: number[] = [];
    const errorCodes: Record<string, number> = {};
    const results = await Promise.all(handles.map(async (handle, side) => {
      await sleep(side * (INTERVAL_MS / 2));
      const sent: Promise<boolean>[] = [];
      for (let i = 0; i < OPS; i++) {
        const s = slot(side, i);
        const started = performance.now();
        const { done } = handle.apply(toChanges(handle.state(), { type: 'editPart', id: s.part.id, edits: [{ path: s.path, value: s.value }] }));
        sent.push(done.then(
          () => { acks.push(performance.now() - started); return true; },
          (error: { code?: string; name?: string }) => {
            const code = error.code ?? error.name ?? 'unknown';
            errorCodes[code] = (errorCodes[code] ?? 0) + 1;
            return false;
          },
        ));
        await sleep(INTERVAL_MS);
      }
      return Promise.all(sent);
    }));
    txHooks.afterRead = undefined;
    await sleep(1000);
    const check = open(reader, sid, strategy);
    await check.ready;
    let kept = 0;
    let silentLost = 0;
    let rejected = 0;
    results.forEach((acked, side) => acked.forEach((ok, i) => {
      const s = slot(side, i);
      const value = s.path.reduce((node: any, key) => node?.[key], check.state().parts.get(s.part.id) as any);
      if (!ok) rejected += 1;
      else if (value === s.value) kept += 1;
      else silentLost += 1;
    }));
    runs.push({ kept, silentLost, rejected, txAttempts, ackMedianMs: round(quantile(acks, 0.5)), ackP95Ms: round(quantile(acks, 0.95)), errorCodes });
    check.close();
    handles.forEach((h) => h.close());
    for (const u of [...users, reader]) await u.dispose();
    for (const p of proxies) await p.close();
  }
  free.push({ strategy: id, runs });
  save('concurrency-free', {
    environment: env,
    freeRun: { parts: PARTS, opsPerClient: OPS, intervalMs: INTERVAL_MS, rttMs: RTT, runs: RUNS, results: free },
  });
  console.log(JSON.stringify({ strategy: id, runs }));
}

process.exit(0);
