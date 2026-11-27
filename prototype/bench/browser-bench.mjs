// 本番ビルドをヘッドレス Chrome で開き、初回描画と伝播の所要時間を測る。
//   npm run build && node bench/browser-bench.mjs [結果の名前]
// BENCH_RUNS で、条件ごとにページを読み直す回数を変えられる（既定 5）。
// CHROME_ARGS で Chrome の起動引数を足せる。GPU 描画は "--enable-gpu --use-angle=gl-egl"。
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, release, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { BASE_URL, launchChrome, startPreview, VIEWPORT } from './chrome.mjs';

const RUNS = Number(process.env.BENCH_RUNS ?? 5);
const SIZES = [100, 300, 1000];
const KINDS = ['sparse', 'dense', 'fanout'];
const METRICS = {
  firstRenderMs: (r) => r.firstRenderMs,
  deriveMs: (r) => r.deriveMs,
  engineMs: (r) => r.propagation.engineMs,
  commitMs: (r) => r.propagation.commitMs,
  paintMs: (r) => r.propagation.paintMs,
  smallEngineMs: (r) => r.smallPropagation?.engineMs,
  smallCommitMs: (r) => r.smallPropagation?.commitMs,
  smallPaintMs: (r) => r.smallPropagation?.paintMs,
  dragMedianMs: (r) => r.drag.medianMs,
  dragP95Ms: (r) => r.drag.p95Ms,
  panMedianMs: (r) => r.pan.medianMs,
  panP95Ms: (r) => r.pan.p95Ms,
  zoomMedianMs: (r) => r.zoom.medianMs,
  zoomP95Ms: (r) => r.zoom.p95Ms,
  heapMB: (r) => r.usedHeapMB,
};

const stats = (values) => {
  const sorted = values.filter((v) => v !== undefined && v !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const round = (v) => Math.round(v * 10) / 10;
  return { median: round(sorted[Math.floor(sorted.length / 2)]), min: round(sorted[0]), max: round(sorted.at(-1)) };
};

const stopPreview = await startPreview();
const chrome = await launchChrome().catch((error) => {
  stopPreview();
  throw error;
});

try {
  const probe = await chrome.openPage(BASE_URL);
  await probe.waitFor("document.readyState === 'complete'");
  const gpu = await probe.evaluate(`(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'WebGL なし';
  })()`);
  await probe.close();

  const environment = {
    date: new Date().toISOString(),
    chrome: chrome.version.product,
    headless: true,
    chromeArgs: process.env.CHROME_ARGS ?? '',
    loadAverageAtStart: loadavg().map((v) => Math.round(v * 100) / 100),
    webglRenderer: gpu,
    viewport: VIEWPORT,
    cpu: cpus()[0].model,
    logicalCpus: cpus().length,
    memoryGB: Number((totalmem() / 2 ** 30).toFixed(1)),
    kernel: release(),
    node: process.version,
    commit: execFileSync('git', ['rev-parse', '--short', 'HEAD']).toString().trim(),
    runsPerCondition: RUNS,
  };
  console.log(environment);

  const rows = [];
  for (const kind of KINDS) {
    for (const size of SIZES) {
      for (const cull of [0, 1]) {
        const runs = [];
        const warnings = new Set();
        for (let i = 0; i < RUNS; i++) {
          const page = await chrome.openPage(`${BASE_URL}?bench=1&kind=${kind}&n=${size}&cull=${cull}&interact=1`);
          await page.waitFor('!!window.__bench');
          runs.push(await page.evaluate('window.__bench'));
          for (const message of page.messages) warnings.add(message);
          await page.close();
        }
        const [first] = runs;
        const row = {
          kind,
          size,
          cull: Boolean(cull),
          wires: first.edgeCount,
          renderedNodes: first.renderedNodes,
          renderedWires: first.renderedEdges,
          domElements: first.domElements,
          events: first.propagation.events,
          changedNodes: first.propagation.changedNodes,
          truncated: first.propagation.truncated,
          ...Object.fromEntries(Object.entries(METRICS).map(([name, get]) => [name, stats(runs.map(get))])),
          consoleMessages: [...warnings],
        };
        rows.push(row);
        console.log(
          [kind, size, cull ? 'cull' : 'all', `wires=${row.wires}`, `dom=${row.domElements}`,
           `first=${row.firstRenderMs.median}`, `prop(engine/commit/paint)=${row.engineMs.median}/${row.commitMs.median}/${row.paintMs.median}`,
           `drag=${row.dragMedianMs.median}`, row.consoleMessages.length ? `warnings=${row.consoleMessages.length}` : ''].join(' '),
        );
      }
    }
  }

  const dir = fileURLToPath(new URL('results', import.meta.url));
  mkdirSync(dir, { recursive: true });
  environment.loadAverageAtEnd = loadavg().map((v) => Math.round(v * 100) / 100);
  writeFileSync(`${dir}/${process.argv[2] ?? 'browser'}.json`, `${JSON.stringify({ environment, rows }, null, 2)}\n`);
} finally {
  await chrome.close();
  stopPreview();
}
